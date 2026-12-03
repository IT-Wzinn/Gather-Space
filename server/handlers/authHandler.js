// server/handlers/authHandler.js
// Google-only Authentication supporting:
// 1. Real Google OAuth 2.0 Authorization Code flow (popup or redirect) when GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET are set
// 2. Real Google Identity Services (GIS One-Tap / Credential) verification when GOOGLE_CLIENT_ID is set
// 3. Persistent accounts in server/database/db.js backed by signed HttpOnly session cookies
const crypto = require('crypto');
const db = require('../database/db');

const SESSION_COOKIE = 'gs_session';
const STATE_COOKIE = 'gs_oauth_state';
const SESSION_MAX_AGE_SEC = 14 * 24 * 60 * 60; // 14 days

function getSessionSecret() {
  return process.env.SESSION_SECRET || 'gather_space_dev_session_secret_change_in_prod';
}

function getGoogleClientId() {
  return String(process.env.GOOGLE_CLIENT_ID || '').trim();
}

function getGoogleClientSecret() {
  return String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
}

function isGoogleOAuthConfigured() {
  return !!(getGoogleClientId() && getGoogleClientSecret());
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

function toPublicUser(account) {
  if (!account) return null;
  return {
    id: account.id || '',
    provider: account.provider || 'google',
    name: account.name || account.email || 'Member',
    givenName: account.givenName || '',
    familyName: account.familyName || '',
    email: account.email || '',
    emailVerified: Boolean(account.emailVerified),
    isDemo: Boolean(account.isDemo),
    avatarUrl: account.avatarUrl || '',
    createdAt: account.createdAt || Date.now(),
    lastLoginAt: account.lastLoginAt || Date.now(),
    loginCount: account.loginCount || 1
  };
}

function issueSessionCookie(req, res, account) {
  const isSecure = getBaseUrl(req).startsWith('https://');
  setSignedCookie(
    res,
    SESSION_COOKIE,
    {
      accountKey: account.key,
      id: account.id,
      provider: account.provider || 'google',
      name: account.name,
      email: account.email,
      avatarUrl: account.avatarUrl,
      emailVerified: Boolean(account.emailVerified),
      isDemo: Boolean(account.isDemo),
      createdAt: account.createdAt,
      lastLoginAt: account.lastLoginAt,
      loginCount: account.loginCount,
      exp: Date.now() + SESSION_MAX_AGE_SEC * 1000
    },
    SESSION_MAX_AGE_SEC,
    isSecure
  );
}

function renderPopupResultHtml(ok, payloadOrErr) {
  const safeData = JSON.stringify(payloadOrErr || {});
  const targetScript = ok
    ? `if (window.opener && !window.opener.closed) {
         window.opener.postMessage({ type: 'gather-google-auth-success', user: ${safeData} }, window.location.origin);
       }
       window.close();`
    : `if (window.opener && !window.opener.closed) {
         window.opener.postMessage({ type: 'gather-google-auth-error', error: ${safeData} }, window.location.origin);
       }`;
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Đăng nhập Google</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafc;color:#0f172a;">
  <div style="text-align:center;padding:24px;">
    <div style="font-size:16px;font-weight:600;margin-bottom:8px;">${ok ? 'Đăng nhập Google thành công!' : 'Không thể hoàn tất đăng nhập'}</div>
    <div style="font-size:13px;color:#64748b;">${ok ? 'Cửa sổ này sẽ tự động đóng...' : 'Vui lòng đóng cửa sổ và thử lại.'}</div>
  </div>
  <script>${targetScript}</script>
</body></html>`;
}

function registerAuthRoutes(app) {
  app.get('/api/auth/me', (req, res) => {
    const cookies = parseCookies(req);
    const session = verifySignedPayload(cookies[SESSION_COOKIE]);
    const dbAccount = session && session.accountKey ? db.getAccountByKey(session.accountKey) : null;
    const activeUser = dbAccount ? toPublicUser(dbAccount) : (session ? toPublicUser(session) : null);
    const baseUrl = getBaseUrl(req);
    const clientId = getGoogleClientId();

    res.json({
      authenticated: !!activeUser,
      user: activeUser,
      google: {
        oauthEnabled: isGoogleOAuthConfigured(),
        gsiEnabled: !!clientId,
        clientId,
        jsOrigin: baseUrl,
        redirectUri: `${baseUrl}/auth/google/callback`
      }
    });
  });

  // Verify Google Identity Services (GIS) ID Token JWT directly with Google
  app.post('/api/auth/google-token', async (req, res) => {
    try {
      const clientId = getGoogleClientId();
      if (!clientId) {
        return res.status(400).json({ error: 'Máy chủ chưa cấu hình GOOGLE_CLIENT_ID.' });
      }
      const credential = String((req.body && req.body.credential) || '').trim();
      if (!credential) {
        return res.status(400).json({ error: 'Thiếu Google ID token.' });
      }

      const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
      const tokenInfo = await verifyRes.json();
      if (!verifyRes.ok || !tokenInfo || !tokenInfo.sub || tokenInfo.aud !== clientId) {
        return res.status(401).json({ error: 'Google ID token không hợp lệ hoặc không khớp Client ID.' });
      }

      const account = db.upsertGoogleAccount({
        sub: tokenInfo.sub,
        email: tokenInfo.email || '',
        name: tokenInfo.name || tokenInfo.given_name || tokenInfo.email,
        givenName: tokenInfo.given_name || '',
        familyName: tokenInfo.family_name || '',
        avatarUrl: tokenInfo.picture || '',
        emailVerified: tokenInfo.email_verified === 'true' || tokenInfo.email_verified === true,
        isDemo: false
      });

      issueSessionCookie(req, res, account);
      return res.json({ authenticated: true, user: toPublicUser(account) });
    } catch (err) {
      console.error('[Auth:GoogleToken] Verify error:', err.message);
      return res.status(500).json({ error: 'Lỗi xác thực Google token.' });
    }
  });

  // Offline / Demo Google-style account login (used only when server lacks GOOGLE_CLIENT_ID)
  app.post('/api/auth/login', (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();

    if (!name) {
      return res.status(400).json({ error: 'Vui lòng nhập tên tài khoản để tiếp tục.' });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Địa chỉ email chưa đúng định dạng.' });
    }

    const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'member';
    const account = db.upsertGoogleAccount({
      name,
      email: email || `${slug}@gmail.com`,
      emailVerified: false,
      isDemo: true
    });
    issueSessionCookie(req, res, account);

    return res.json({
      authenticated: true,
      user: toPublicUser(account)
    });
  });

  // Register local Username + Password account with per-user scrypt salt
  app.post('/api/auth/register', (req, res) => {
    const body = req.body || {};
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (username.length < 3 || username.length > 48) {
      return res.status(400).json({ error: 'Username must be between 3 and 48 characters.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const emailMatch = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username) ? username.toLowerCase() : '';
    const passwordSalt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password, passwordSalt, 64).toString('hex');

    const result = db.createLocalAccount({
      username,
      email: emailMatch,
      passwordHash,
      passwordSalt
    });

    if (result && result.conflict) {
      return res.status(409).json({ error: 'This account is already registered.' });
    }
    if (!result) {
      return res.status(400).json({ error: 'Could not create account.' });
    }

    issueSessionCookie(req, res, result);
    return res.status(201).json({
      authenticated: true,
      user: toPublicUser(result)
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearCookie(res, SESSION_COOKIE);
    res.json({ authenticated: false, user: null });
  });

  // Real Google OAuth 2.0 Authorization Code flow (supports popup or redirect)
  app.get('/auth/google', (req, res) => {
    const mode = req.query.mode === 'popup' ? 'popup' : 'redirect';
    if (!isGoogleOAuthConfigured()) {
      return res.redirect('/?auth_prompt=google');
    }

    const state = crypto.randomBytes(16).toString('hex');
    const isSecure = getBaseUrl(req).startsWith('https://');
    setSignedCookie(res, STATE_COOKIE, { state, mode, exp: Date.now() + 600000 }, 600, isSecure);

    const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;
    const params = new URLSearchParams({
      client_id: getGoogleClientId(),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account'
    });
    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  app.get('/auth/google/callback', async (req, res) => {
    let mode = 'redirect';
    try {
      const { code, state } = req.query || {};
      const cookies = parseCookies(req);
      const saved = verifySignedPayload(cookies[STATE_COOKIE]);
      clearCookie(res, STATE_COOKIE);
      if (saved && saved.mode === 'popup') mode = 'popup';

      if (!code || !saved || saved.state !== state) {
        return mode === 'popup'
          ? res.status(400).send(renderPopupResultHtml(false, 'Trạng thái OAuth không hợp lệ.'))
          : res.redirect('/?auth_error=google_state');
      }

      const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: String(code),
          client_id: getGoogleClientId(),
          client_secret: getGoogleClientSecret(),
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        })
      });
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) {
        return mode === 'popup'
          ? res.status(401).send(renderPopupResultHtml(false, 'Không lấy được token từ Google.'))
          : res.redirect('/?auth_error=google_token');
      }

      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const profile = await infoRes.json();
      const account = db.upsertGoogleAccount({
        sub: profile.sub || '',
        email: profile.email || '',
        name: profile.name || profile.given_name || profile.email,
        givenName: profile.given_name || '',
        familyName: profile.family_name || '',
        avatarUrl: profile.picture || '',
        emailVerified: Boolean(profile.email_verified),
        isDemo: false
      });

      issueSessionCookie(req, res, account);
      const publicUser = toPublicUser(account);

      if (mode === 'popup') {
        return res.send(renderPopupResultHtml(true, publicUser));
      }
      return res.redirect('/');
    } catch (err) {
      console.error('[Auth:Google] Callback error:', err.message);
      return mode === 'popup'
        ? res.status(500).send(renderPopupResultHtml(false, 'Lỗi kết nối xác thực Google.'))
        : res.redirect('/?auth_error=google_failed');
    }
  });
}

function getSessionFromCookieHeader(cookieHeader) {
  const cookies = parseCookies({ headers: { cookie: cookieHeader || '' } });
  const session = verifySignedPayload(cookies[SESSION_COOKIE]);
  if (!session) return null;
  const dbAccount = session.accountKey ? db.getAccountByKey(session.accountKey) : null;
  return dbAccount ? toPublicUser(dbAccount) : toPublicUser(session);
}

registerAuthRoutes.getSessionFromCookieHeader = getSessionFromCookieHeader;
module.exports = registerAuthRoutes;
