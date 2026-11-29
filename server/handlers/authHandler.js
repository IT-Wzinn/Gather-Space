// server/handlers/authHandler.js
// Authentication routes supporting real Google & GitHub OAuth 2.0 (when configured via env vars)
// with signed HTTP-only session cookies and interactive session sign-in fallback.
const crypto = require('crypto');

const SESSION_COOKIE = 'gs_session';
const STATE_COOKIE = 'gs_oauth_state';
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60;

function getSessionSecret() {
  return process.env.SESSION_SECRET || 'gather_space_dev_session_secret_change_in_prod';
}

function parseCookies(req) {
  const header = (req && req.headers && req.headers.cookie) || '';
  const map = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx <= 0) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  });
  return map;
}

function signPayload(dataObj) {
  const b64 = Buffer.from(JSON.stringify(dataObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

function verifySignedPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const b64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(b64).digest('base64url');
  const bufA = Buffer.from(sig);
  const bufB = Buffer.from(expectedSig);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function setSignedCookie(res, name, payload, maxAgeSec, isSecure) {
  const signed = signPayload(payload);
  const attrs = [
    `${name}=${encodeURIComponent(signed)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (isSecure) attrs.push('Secure');
  const prev = res.getHeader('Set-Cookie');
  const nextList = Array.isArray(prev) ? [...prev, attrs.join('; ')] : prev ? [prev, attrs.join('; ')] : [attrs.join('; ')];
  res.setHeader('Set-Cookie', nextList);
}

function clearCookie(res, name) {
  const prev = res.getHeader('Set-Cookie');
  const line = `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  const nextList = Array.isArray(prev) ? [...prev, line] : prev ? [prev, line] : [line];
  res.setHeader('Set-Cookie', nextList);
}

function getBaseUrl(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

function isGoogleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function isGithubConfigured() {
  return !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

function buildSessionUser(raw) {
  const name = String(raw.name || raw.username || 'User').trim().slice(0, 64);
  const email = String(raw.email || '').trim().slice(0, 120);
  const username = String(raw.username || '').trim().slice(0, 64);
  const provider = raw.provider === 'github' ? 'github' : 'google';
  const avatarUrl = typeof raw.avatarUrl === 'string' && /^https?:\/\//i.test(raw.avatarUrl) ? raw.avatarUrl : '';
  return {
    provider,
    name: name || username || email || 'User',
    email: email || (username ? `@${username}` : ''),
    username,
    avatarUrl,
    exp: Date.now() + SESSION_MAX_AGE_SEC * 1000
  };
}

function registerAuthRoutes(app) {
  app.get('/api/auth/me', (req, res) => {
    const cookies = parseCookies(req);
    const session = verifySignedPayload(cookies[SESSION_COOKIE]);
    res.json({
      authenticated: !!session,
      user: session
        ? {
            provider: session.provider,
            name: session.name,
            email: session.email,
            username: session.username || '',
            avatarUrl: session.avatarUrl || ''
          }
        : null,
      providers: {
        google: isGoogleConfigured(),
        github: isGithubConfigured()
      }
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const body = req.body || {};
    const provider = body.provider === 'github' ? 'github' : 'google';
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const username = String(body.username || '').trim();

    if (!name && !username) {
      return res.status(400).json({ error: 'Vui lòng nhập tên tài khoản để đăng nhập.' });
    }

    const isGhHandle = provider === 'github' && email && !email.includes('@');
    const finalUsername = username || (isGhHandle ? email.replace(/^@/, '') : '');
    const finalEmail = isGhHandle
      ? `@${email.replace(/^@/, '')}`
      : (email || (finalUsername ? `@${finalUsername}` : ''));

    const user = buildSessionUser({
      provider,
      name: name || finalUsername,
      email: finalEmail,
      username: finalUsername
    });
    const isSecure = getBaseUrl(req).startsWith('https://');
    setSignedCookie(res, SESSION_COOKIE, user, SESSION_MAX_AGE_SEC, isSecure);

    return res.json({
      authenticated: true,
      user: {
        provider: user.provider,
        name: user.name,
        email: user.email,
        username: user.username,
        avatarUrl: user.avatarUrl
      }
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearCookie(res, SESSION_COOKIE);
    res.json({ authenticated: false, user: null });
  });

  // Real Google OAuth 2.0
  app.get('/auth/google', (req, res) => {
    if (!isGoogleConfigured()) {
      return res.redirect('/?auth_prompt=google');
    }
    const state = crypto.randomBytes(16).toString('hex');
    const isSecure = getBaseUrl(req).startsWith('https://');
    setSignedCookie(res, STATE_COOKIE, { state, provider: 'google', exp: Date.now() + 600000 }, 600, isSecure);

    const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account'
    });
    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  app.get('/auth/google/callback', async (req, res) => {
    try {
      const { code, state } = req.query || {};
      const cookies = parseCookies(req);
      const saved = verifySignedPayload(cookies[STATE_COOKIE]);
      clearCookie(res, STATE_COOKIE);

      if (!code || !saved || saved.provider !== 'google' || saved.state !== state) {
        return res.redirect('/?auth_error=google_state');
      }

      const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: String(code),
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        })
      });
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) {
        return res.redirect('/?auth_error=google_token');
      }

      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const profile = await infoRes.json();
      const user = buildSessionUser({
        provider: 'google',
        name: profile.name || profile.given_name || profile.email,
        email: profile.email || '',
        avatarUrl: profile.picture || ''
      });
      const isSecure = getBaseUrl(req).startsWith('https://');
      setSignedCookie(res, SESSION_COOKIE, user, SESSION_MAX_AGE_SEC, isSecure);
      return res.redirect('/');
    } catch (err) {
      console.error('[Auth:Google] Callback error:', err.message);
      return res.redirect('/?auth_error=google_failed');
    }
  });

  // Real GitHub OAuth 2.0
  app.get('/auth/github', (req, res) => {
    if (!isGithubConfigured()) {
      return res.redirect('/?auth_prompt=github');
    }
    const state = crypto.randomBytes(16).toString('hex');
    const isSecure = getBaseUrl(req).startsWith('https://');
    setSignedCookie(res, STATE_COOKIE, { state, provider: 'github', exp: Date.now() + 600000 }, 600, isSecure);

    const redirectUri = `${getBaseUrl(req)}/auth/github/callback`;
    const params = new URLSearchParams({
      client_id: process.env.GITHUB_CLIENT_ID,
      redirect_uri: redirectUri,
      scope: 'read:user user:email',
      state
    });
    return res.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
  });

  app.get('/auth/github/callback', async (req, res) => {
    try {
      const { code, state } = req.query || {};
      const cookies = parseCookies(req);
      const saved = verifySignedPayload(cookies[STATE_COOKIE]);
      clearCookie(res, STATE_COOKIE);

      if (!code || !saved || saved.provider !== 'github' || saved.state !== state) {
        return res.redirect('/?auth_error=github_state');
      }

      const redirectUri = `${getBaseUrl(req)}/auth/github/callback`;
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          client_id: process.env.GITHUB_CLIENT_ID,
          client_secret: process.env.GITHUB_CLIENT_SECRET,
          code: String(code),
          redirect_uri: redirectUri
        })
      });
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) {
        return res.redirect('/?auth_error=github_token');
      }

      const ghHeaders = {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Gather-Space-App'
      };
      const userRes = await fetch('https://api.github.com/user', { headers: ghHeaders });
      const ghUser = await userRes.json();

      let primaryEmail = ghUser.email || '';
      if (!primaryEmail) {
        try {
          const emailsRes = await fetch('https://api.github.com/user/emails', { headers: ghHeaders });
          const emails = await emailsRes.json();
          if (Array.isArray(emails)) {
            const best = emails.find(e => e.primary && e.verified) || emails.find(e => e.verified) || emails[0];
            if (best && best.email) primaryEmail = best.email;
          }
        } catch {}
      }

      const user = buildSessionUser({
        provider: 'github',
        name: ghUser.name || ghUser.login,
        username: ghUser.login || '',
        email: primaryEmail || (ghUser.login ? `@${ghUser.login}` : ''),
        avatarUrl: ghUser.avatar_url || ''
      });
      const isSecure = getBaseUrl(req).startsWith('https://');
      setSignedCookie(res, SESSION_COOKIE, user, SESSION_MAX_AGE_SEC, isSecure);
      return res.redirect('/');
    } catch (err) {
      console.error('[Auth:GitHub] Callback error:', err.message);
      return res.redirect('/?auth_error=github_failed');
    }
  });
}

module.exports = registerAuthRoutes;
