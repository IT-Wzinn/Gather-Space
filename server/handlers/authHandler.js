// server/handlers/authHandler.js
// Google-only Authentication supporting:
// 1. Real Google OAuth 2.0 Authorization Code flow (popup or redirect) when GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET are set
// 2. Real Google Identity Services (GIS One-Tap / Credential) verification when GOOGLE_CLIENT_ID is set
// 3. Persistent accounts in server/database/db.js backed by signed HttpOnly session cookies
const crypto = require('crypto');
const db = require('../database/db');

const SESSION_COOKIE = 'gs_session';
const STATE_COOKIE = 'gs_oauth_state';
const ROOM_ACCESS_COOKIE = 'gs_room_access';
const SESSION_MAX_AGE_SEC = 14 * 24 * 60 * 60; // 14 days
const ROOM_ACCESS_MAX_AGE_SEC = 12 * 60 * 60; // 12 hours

let _ephemeralDevSecret = null;
function getSessionSecret() {
  const configured = String(process.env.SESSION_SECRET || '').trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET environment variable must be configured in production.');
  }
  if (!_ephemeralDevSecret) {
    _ephemeralDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return _ephemeralDevSecret;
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
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || Date.now() > parsed.exp) {
      return null;
    }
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

function clearCookie(res, name, isSecure = false) {
  const prev = res.getHeader('Set-Cookie');
  const attrs = [`${name}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecure) attrs.push('Secure');
  const line = attrs.join('; ');
  const nextList = Array.isArray(prev) ? [...prev, line] : prev ? [prev, line] : [line];
  res.setHeader('Set-Cookie', nextList);
}

function isTrustedHost(rawHost) {
  const hostNoPort = String(rawHost || '').split(':')[0].trim().toLowerCase();
  if (!hostNoPort) return false;
  if (
    hostNoPort === 'localhost'
    || hostNoPort === '127.0.0.1'
    || /^192\.168\.\d+\.\d+$/.test(hostNoPort)
    || /^10\.\d+\.\d+\.\d+$/.test(hostNoPort)
  ) {
    return true;
  }
  const extraHosts = String(process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => {
      try { return new URL(s.trim()).hostname.toLowerCase(); } catch { return ''; }
    })
    .filter(Boolean);
  return extraHosts.includes(hostNoPort);
}

function getBaseUrl(req) {
  const publicBase = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (publicBase) return publicBase;

  const rawProto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'https' ? 'https' : 'http';
  const rawHost = (req.headers['x-forwarded-host'] || (typeof req.get === 'function' ? req.get('host') : '') || 'localhost:3000').split(',')[0].trim();
  const safeHost = isTrustedHost(rawHost) ? rawHost : 'localhost:3000';
  return `${proto}://${safeHost}`;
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

function escapeJsonForInlineScript(value) {
  return JSON.stringify(value === undefined ? {} : value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\//g, '\\u002f')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function renderPopupResultHtml(ok, payloadOrErr) {
  const safeData = escapeJsonForInlineScript(payloadOrErr || {});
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

  // Offline / Demo Google-style account login (disabled when Google Client ID is set unless ALLOW_DEMO_LOGIN=true)
  app.post('/api/auth/login', (req, res) => {
    if (getGoogleClientId() && process.env.ALLOW_DEMO_LOGIN !== 'true') {
      return res.status(403).json({ error: 'Demo login is disabled when Google OAuth is configured.' });
    }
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

  // Authenticate local Username + Password account registered via /api/auth/register
  app.post('/api/auth/login-local', (req, res) => {
    const body = req.body || {};
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const account = db.verifyLocalAccountPassword(username, password);
    if (!account) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    issueSessionCookie(req, res, account);
    return res.json({
      authenticated: true,
      user: toPublicUser(account)
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const isSecure = getBaseUrl(req).startsWith('https://');
    clearCookie(res, SESSION_COOKIE, isSecure);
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
      const isSecure = getBaseUrl(req).startsWith('https://');
      clearCookie(res, STATE_COOKIE, isSecure);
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
      if (!infoRes.ok || !profile || !profile.sub) {
        return mode === 'popup'
          ? res.status(401).send(renderPopupResultHtml(false, 'Không lấy được thông tin tài khoản Google hợp lệ.'))
          : res.redirect('/?auth_error=google_userinfo');
      }
      const account = db.upsertGoogleAccount({
        sub: String(profile.sub),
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
  const publicUser = dbAccount ? toPublicUser(dbAccount) : toPublicUser(session);
  if (publicUser) {
    publicUser.accountKey = (dbAccount && dbAccount.key) || session.accountKey || session.id || '';
  }
  return publicUser;
}

function getSessionFromRequest(req) {
  const cookieHeader = (req && req.headers && req.headers.cookie) || '';
  return getSessionFromCookieHeader(cookieHeader);
}

function getUnlockedRoomsFromCookieHeader(cookieHeader) {
  const cookies = parseCookies({ headers: { cookie: cookieHeader || '' } });
  const parsed = verifySignedPayload(cookies[ROOM_ACCESS_COOKIE]);
  const set = new Set();
  if (!parsed || !parsed.rooms || typeof parsed.rooms !== 'object') return set;
  const now = Date.now();
  for (const [slug, exp] of Object.entries(parsed.rooms)) {
    if (typeof exp === 'number' && exp > now) {
      set.add(slug);
    }
  }
  return set;
}

function issueRoomAccessCookie(req, res, slug) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) return;
  const cookies = parseCookies(req);
  const existing = verifySignedPayload(cookies[ROOM_ACCESS_COOKIE]);
  const now = Date.now();
  const nextRooms = {};
  if (existing && existing.rooms && typeof existing.rooms === 'object') {
    for (const [k, exp] of Object.entries(existing.rooms)) {
      if (typeof exp === 'number' && exp > now) {
        nextRooms[k] = exp;
      }
    }
  }
  nextRooms[cleanSlug] = now + ROOM_ACCESS_MAX_AGE_SEC * 1000;
  const isSecure = getBaseUrl(req).startsWith('https://');
  setSignedCookie(
    res,
    ROOM_ACCESS_COOKIE,
    { rooms: nextRooms, exp: now + ROOM_ACCESS_MAX_AGE_SEC * 1000 },
    ROOM_ACCESS_MAX_AGE_SEC,
    isSecure
  );
}

function createRoomAccessToken(slug) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) return '';
  return signPayload({
    type: 'room_access',
    slug: cleanSlug,
    exp: Date.now() + ROOM_ACCESS_MAX_AGE_SEC * 1000
  });
}

function verifyRoomAccessToken(token, slug) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!token || !cleanSlug) return false;
  const payload = verifySignedPayload(token);
  return Boolean(payload && payload.type === 'room_access' && payload.slug === cleanSlug && payload.exp && Date.now() <= payload.exp);
}

function isRoomAccessAuthorized(socket, roomMeta, payload = {}, database = db) {
  if (!roomMeta || roomMeta.privacy !== 'locked') return true;
  const slug = String(roomMeta.slug || roomMeta.id || '').trim().toLowerCase();
  const authUser = socket && socket.data ? socket.data.authUser : null;
  if (authUser && roomMeta.ownerKey && authUser.accountKey === roomMeta.ownerKey) {
    return true;
  }
  const unlockedSet = socket && socket.data ? socket.data.unlockedRooms : null;
  if (unlockedSet && slug && unlockedSet.has(slug)) {
    return true;
  }
  const token = payload && typeof payload.roomAccessToken === 'string' ? payload.roomAccessToken : '';
  if (token && verifyRoomAccessToken(token, slug)) {
    if (unlockedSet && slug) unlockedSet.add(slug);
    return true;
  }
  const passcode = payload && typeof payload.passcode === 'string' ? payload.passcode : '';
  if (passcode && database && typeof database.verifyRoomPasscode === 'function') {
    const check = database.verifyRoomPasscode(slug, passcode);
    if (check && check.valid) {
      if (unlockedSet && slug) unlockedSet.add(slug);
      return true;
    }
  }
  return false;
}

registerAuthRoutes.getSessionFromCookieHeader = getSessionFromCookieHeader;
registerAuthRoutes.getSessionFromRequest = getSessionFromRequest;
registerAuthRoutes.getUnlockedRoomsFromCookieHeader = getUnlockedRoomsFromCookieHeader;
registerAuthRoutes.issueRoomAccessCookie = issueRoomAccessCookie;
registerAuthRoutes.createRoomAccessToken = createRoomAccessToken;
registerAuthRoutes.verifyRoomAccessToken = verifyRoomAccessToken;
registerAuthRoutes.isRoomAccessAuthorized = isRoomAccessAuthorized;
registerAuthRoutes.signPayload = signPayload;
registerAuthRoutes.verifySignedPayload = verifySignedPayload;
registerAuthRoutes.renderPopupResultHtml = renderPopupResultHtml;
module.exports = registerAuthRoutes;
