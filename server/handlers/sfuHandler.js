// server/handlers/sfuHandler.js
// Quản lý cấp phát Dynamic TURN Credentials (Coturn HMAC-SHA1)
// và Adaptive Mesh -> SFU Token / Topology (LiveKit HS256 JWT)

const crypto = require('node:crypto');

const DEFAULT_TURN_TTL_SECONDS = 3600;
const DEFAULT_SFU_THRESHOLD = 4;

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  let b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  return Buffer.from(b64, 'base64');
}

/**
 * Sinh cặp username/credential tạm thời theo chuẩn Coturn REST API (use-auth-secret).
 * username = "<unix_expiry>:<label>", credential = Base64(HMAC-SHA1(secret, username))
 */
function generateTurnCredentials({
  secret,
  username = 'gather',
  ttlSeconds = DEFAULT_TURN_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000)
}) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('TURN_SECRET is required to generate ephemeral TURN credentials');
  }
  const safeTtl = Math.max(60, Math.min(86400, Number(ttlSeconds) || DEFAULT_TURN_TTL_SECONDS));
  const cleanLabel = String(username || 'gather').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32) || 'gather';
  const expiresAt = Math.floor(nowSeconds) + safeTtl;
  const turnUsername = `${expiresAt}:${cleanLabel}`;
  const credential = crypto.createHmac('sha1', secret).update(turnUsername).digest('base64');

  return {
    username: turnUsername,
    credential,
    ttl: safeTtl,
    expiresAt
  };
}

/**
 * Quyết định mô hình truyền tải WebRTC thích ứng theo số lượng thành viên.
 */
function decideTopologyMode({
  peerCount = 0,
  sfuEnabled = false,
  threshold = DEFAULT_SFU_THRESHOLD,
  forceSfu = false
} = {}) {
  if (!sfuEnabled) return 'mesh';
  const safeThreshold = Math.max(1, Number(threshold) || DEFAULT_SFU_THRESHOLD);
  if (forceSfu || Number(peerCount) > safeThreshold) {
    return 'sfu';
  }
  return 'mesh';
}

/**
 * Tổng hợp cấu hình ICE (STUN + Dynamic/Static TURN) và SFU cho Client qua /api/rtc-config.
 */
function buildRtcConfig(env = process.env, userLabel = 'gather') {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ];

  const turnUrls = String(env.TURN_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let turnConfigured = false;
  let turnExpiresAt = null;

  if (turnUrls.length > 0) {
    const turnServer = { urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls };
    if (env.TURN_SECRET) {
      const creds = generateTurnCredentials({
        secret: String(env.TURN_SECRET),
        username: userLabel,
        ttlSeconds: Number(env.TURN_TTL_SECONDS) || DEFAULT_TURN_TTL_SECONDS
      });
      turnServer.username = creds.username;
      turnServer.credential = creds.credential;
      turnExpiresAt = creds.expiresAt;
      turnConfigured = true;
    } else {
      if (env.TURN_USERNAME) turnServer.username = String(env.TURN_USERNAME);
      if (env.TURN_CREDENTIAL) turnServer.credential = String(env.TURN_CREDENTIAL);
      turnConfigured = true;
    }
    iceServers.push(turnServer);
  }

  const rawPolicy = String(env.ICE_TRANSPORT_POLICY || 'all').trim().toLowerCase();
  const iceTransportPolicy = rawPolicy === 'relay' ? 'relay' : 'all';

  const sfuUrl = String(env.LIVEKIT_URL || '').trim();
  const sfuKey = String(env.LIVEKIT_API_KEY || '').trim();
  const sfuSecret = String(env.LIVEKIT_API_SECRET || '').trim();
  const sfuEnabled = Boolean(sfuUrl && sfuKey && sfuSecret);
  const sfuThreshold = Math.max(2, Number(env.SFU_PEER_THRESHOLD) || DEFAULT_SFU_THRESHOLD);
  const forceSfu = String(env.FORCE_SFU || '').trim().toLowerCase() === 'true';

  return {
    status: 'ok',
    iceServers,
    iceTransportPolicy,
    turnConfigured,
    turnExpiresAt,
    sfu: {
      enabled: sfuEnabled,
      url: sfuEnabled ? sfuUrl : '',
      threshold: sfuThreshold,
      forceSfu
    }
  };
}

/**
 * Tạo LiveKit-compatible HS256 JWT Access Token bằng node:crypto thuần.
 */
function createLiveKitAccessToken({
  apiKey,
  apiSecret,
  roomName,
  identity,
  name = '',
  ttlSeconds = 3600,
  nowSeconds = Math.floor(Date.now() / 1000)
}) {
  if (!apiKey || !apiSecret) {
    throw new Error('LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required');
  }
  if (!roomName || !identity) {
    throw new Error('roomName and identity are required');
  }

  const header = { alg: 'HS256', typ: 'JWT' };
  const safeNow = Math.floor(nowSeconds);
  const safeTtl = Math.max(60, Math.min(86400, Number(ttlSeconds) || 3600));

  const payload = {
    iss: String(apiKey),
    sub: String(identity),
    name: String(name || identity).slice(0, 64),
    nbf: safeNow,
    exp: safeNow + safeTtl,
    video: {
      room: String(roomName),
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true
    }
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const sig = crypto.createHmac('sha256', String(apiSecret)).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

/**
 * Xác thực JWT HS256 (dùng cho test và kiểm tra chữ ký nội bộ).
 */
function verifyHs256Jwt(token, apiSecret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!token || typeof token !== 'string') return { valid: false, reason: 'missing_token' };
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, reason: 'invalid_format' };

  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', String(apiSecret || '')).update(signingInput).digest()
  );

  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'bad_signature' };
  }

  let payload = null;
  try {
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch (_) {
    return { valid: false, reason: 'bad_payload' };
  }

  if (Number.isFinite(payload.exp) && nowSeconds > payload.exp) {
    return { valid: false, reason: 'expired' };
  }
  return { valid: true, payload };
}

function registerSfuRoutes(app, { getSessionFromRequest } = {}) {
  app.get('/api/rtc-config', (req, res) => {
    const authUser = typeof getSessionFromRequest === 'function' ? getSessionFromRequest(req) : null;
    const label = (authUser && (authUser.username || authUser.id)) || 'gather';
    return res.json(buildRtcConfig(process.env, label));
  });

  app.post('/api/sfu/token', (req, res) => {
    const body = req.body || {};
    const roomId = String(body.roomId || '').trim().slice(0, 80);
    if (!roomId) {
      return res.status(400).json({ status: 'error', message: 'roomId is required' });
    }

    const sfuUrl = String(process.env.LIVEKIT_URL || '').trim();
    const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
    const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
    const threshold = Math.max(2, Number(process.env.SFU_PEER_THRESHOLD) || DEFAULT_SFU_THRESHOLD);
    const forceSfu = String(process.env.FORCE_SFU || '').trim().toLowerCase() === 'true';

    if (!sfuUrl || !apiKey || !apiSecret) {
      return res.json({
        status: 'ok',
        sfuEnabled: false,
        mode: 'mesh',
        threshold,
        forceSfu,
        url: '',
        token: null,
        reason: 'SFU not configured; using P2P Full Mesh'
      });
    }

    const authUser = typeof getSessionFromRequest === 'function' ? getSessionFromRequest(req) : null;
    const identity = String(body.identity || (authUser && authUser.accountKey) || `peer_${crypto.randomBytes(4).toString('hex')}`).slice(0, 64);
    const name = String(body.peerName || (authUser && authUser.name) || 'Member').slice(0, 64);

    const token = createLiveKitAccessToken({
      apiKey,
      apiSecret,
      roomName: roomId,
      identity,
      name
    });

    return res.json({
      status: 'ok',
      sfuEnabled: true,
      mode: 'sfu',
      threshold,
      forceSfu,
      url: sfuUrl,
      token
    });
  });
}

module.exports = {
  DEFAULT_TURN_TTL_SECONDS,
  DEFAULT_SFU_THRESHOLD,
  generateTurnCredentials,
  decideTopologyMode,
  buildRtcConfig,
  createLiveKitAccessToken,
  verifyHs256Jwt,
  registerSfuRoutes
};
