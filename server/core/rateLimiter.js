// server/core/rateLimiter.js
// Shared HTTP & Socket.IO sliding-window rate limiters and same-space player validation helpers

/**
 * Verifies that both sender and target exist in WorldState as human players
 * within the same spaceId (and target !== sender).
 */
function resolveSameSpaceTarget(worldState, senderSocketId, targetId) {
  if (!worldState || typeof targetId !== 'string' || !targetId.trim()) return null;
  if (targetId === senderSocketId) return null;
  const sender = worldState.getPlayer(senderSocketId);
  const target = worldState.getPlayer(targetId);
  if (!sender || !target || target.isNpc) return null;
  const senderSpace = sender.spaceId || 'default-office';
  const targetSpace = target.spaceId || 'default-office';
  if (senderSpace !== targetSpace) return null;
  return { sender, target };
}

/**
 * Creates a lightweight per-IP fixed-window Express rate limiter.
 */
function createHttpRateLimiter({ windowMs = 60000, max = 30, message = 'Too many requests. Please try again later.' } = {}) {
  const hits = new Map(); // ip -> { count, resetAt }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(key);
    }
  }, Math.max(windowMs, 30000));
  if (typeof timer.unref === 'function') timer.unref();

  return function httpRateLimiter(req, res, next) {
    const ip = String(req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
    const now = Date.now();
    let entry = hits.get(ip);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ status: 'error', message });
    }
    return next();
  };
}

/**
 * Attaches or retrieves a per-socket rate limiter for named buckets.
 */
function getSocketRateLimiter(socket) {
  if (!socket) return { allow: () => true };
  if (!socket.data) socket.data = {};
  if (!socket.data._rateBuckets) {
    socket.data._rateBuckets = new Map(); // bucket -> { count, resetAt }
  }
  const buckets = socket.data._rateBuckets;
  return {
    allow(bucket, { windowMs = 1000, max = 30 } = {}) {
      const now = Date.now();
      let entry = buckets.get(bucket);
      if (!entry || now >= entry.resetAt) {
        entry = { count: 0, resetAt: now + windowMs };
        buckets.set(bucket, entry);
      }
      entry.count += 1;
      return entry.count <= max;
    }
  };
}

module.exports = {
  resolveSameSpaceTarget,
  createHttpRateLimiter,
  getSocketRateLimiter
};
