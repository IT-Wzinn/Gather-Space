// server/core/redisAdapter.js
// Kết nối Socket.io Redis Adapter (@socket.io/redis-adapter) & Pub/Sub đồng bộ WorldState liên node
// Tự động fallback về single-node memory adapter nếu không cấu hình REDIS_URL

const WORLDSTATE_CHANNEL = 'gs:worldstate:sync';

/**
 * Gắn 2 chiều đồng bộ WorldState lên bất kỳ Pub/Sub bus nào (Redis thật hoặc bus giả lập trong unit test).
 */
function bindWorldStatePubSub(worldState, { publish, onMessage, io = null } = {}) {
  if (!worldState) return () => {};

  const handleIncoming = (rawMsg) => {
    let evt = rawMsg;
    if (typeof rawMsg === 'string') {
      try {
        evt = JSON.parse(rawMsg);
      } catch (_) {
        return;
      }
    }
    if (!evt || !evt.type || evt.instanceId === worldState.instanceId) return;

    if (evt.type === 'sync_request') {
      if (typeof publish === 'function') {
        worldState.getLocalHumanPlayers().forEach((player) => {
          publish(JSON.stringify({
            type: 'upsert',
            instanceId: worldState.instanceId,
            player: { ...player },
            sentAt: Date.now()
          }));
        });
      }
      return;
    }

    const res = worldState.applyRemoteSyncEvent(evt);
    if (io && res && res.pruned && res.pruned.length > 0 && evt.type === 'instance_down') {
      res.pruned.forEach((p) => {
        const spaceId = p.spaceId || 'default-office';
        io.to(`space_${spaceId}`).emit('PLAYER_LEFT', { playerId: p.id });
      });
    }
  };

  worldState.setSyncHandler((evt) => {
    if (typeof publish === 'function') {
      publish(JSON.stringify(evt));
    }
  });

  let unsub = null;
  if (typeof onMessage === 'function') {
    unsub = onMessage(handleIncoming);
  }

  return () => {
    worldState.setSyncHandler(null);
    if (typeof unsub === 'function') unsub();
  };
}

/**
 * Khởi tạo Redis Pub/Sub Adapter cho Socket.io và đồng bộ WorldState nếu có REDIS_URL.
 */
async function setupRedisScaling({ io, worldState, redisUrl = process.env.REDIS_URL } = {}) {
  const url = String(redisUrl || '').trim();
  const instanceId = worldState ? worldState.instanceId : 'node-default';

  if (!url) {
    return {
      enabled: false,
      connected: false,
      instanceId,
      mode: 'memory-single-node',
      close: async () => {}
    };
  }

  let createClient;
  let createAdapter;
  try {
    ({ createClient } = require('redis'));
    ({ createAdapter } = require('@socket.io/redis-adapter'));
  } catch (err) {
    console.warn('[Redis] redis/@socket.io/redis-adapter not available, falling back to memory adapter:', err.message);
    return {
      enabled: false,
      connected: false,
      instanceId,
      mode: 'memory-fallback',
      close: async () => {}
    };
  }

  const pubClient = createClient({ url });
  const subClient = pubClient.duplicate();
  const stateSubClient = pubClient.duplicate();

  [pubClient, subClient, stateSubClient].forEach((client) => {
    client.on('error', (err) => {
      console.warn('[Redis] Client error:', err && err.message ? err.message : err);
    });
  });

  try {
    await Promise.all([
      pubClient.connect(),
      subClient.connect(),
      stateSubClient.connect()
    ]);

    if (io) {
      io.adapter(createAdapter(pubClient, subClient));
    }

    let unbind = null;
    if (worldState) {
      let subscribedHandler = null;
      await stateSubClient.subscribe(WORLDSTATE_CHANNEL, (message) => {
        if (subscribedHandler) subscribedHandler(message);
      });

      unbind = bindWorldStatePubSub(worldState, {
        io,
        publish: (msg) => {
          pubClient.publish(WORLDSTATE_CHANNEL, msg).catch(() => {});
        },
        onMessage: (fn) => {
          subscribedHandler = fn;
          return () => { subscribedHandler = null; };
        }
      });

      // Yêu cầu các node khác gửi lại snapshot người chơi đang online
      await pubClient.publish(WORLDSTATE_CHANNEL, JSON.stringify({
        type: 'sync_request',
        instanceId: worldState.instanceId,
        sentAt: Date.now()
      }));
    }

    console.log(`[Redis] Connected to ${url} (Instance: ${instanceId}) — Socket.io Redis Adapter & WorldState Pub/Sub active`);

    return {
      enabled: true,
      connected: true,
      instanceId,
      mode: 'redis-pubsub',
      close: async () => {
        if (worldState) {
          try {
            await pubClient.publish(WORLDSTATE_CHANNEL, JSON.stringify({
              type: 'instance_down',
              instanceId: worldState.instanceId,
              sentAt: Date.now()
            }));
          } catch (_) {}
        }
        if (unbind) unbind();
        await Promise.allSettled([
          stateSubClient.quit(),
          subClient.quit(),
          pubClient.quit()
        ]);
      }
    };
  } catch (err) {
    console.warn(`[Redis] Could not connect to ${url} (${err.message}). Falling back to single-node memory adapter.`);
    await Promise.allSettled([
      stateSubClient.quit().catch(() => {}),
      subClient.quit().catch(() => {}),
      pubClient.quit().catch(() => {})
    ]);
    return {
      enabled: false,
      connected: false,
      instanceId,
      mode: 'memory-fallback',
      close: async () => {}
    };
  }
}

module.exports = {
  WORLDSTATE_CHANNEL,
  bindWorldStatePubSub,
  setupRedisScaling
};
