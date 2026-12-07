const crypto = require('crypto');
const Redis = require('ioredis');
const { createAdapter } = require('@socket.io/redis-adapter');
const env = require('../config/env');

let client = null;
let pubClient = null;
let subClient = null;
let redisConnected = false;
let socketAdapterActive = false;
let lastRedisError = null;
const memoryCache = new Map();
const memoryLocks = new Map();

const FORBIDDEN_PHI_CACHE_KEYS = ['diagnosis', 'symptoms', 'clinical_notes', 'allergies', 'medications', 'prescription_pdf', 'patient_phone', 'abha_token'];

function assertNoPhiInCachePayload(key, value) {
  if (/^(rx|ehr|patient_record|clinical):/i.test(String(key || ''))) {
    throw new Error(`PHI cache guard rejected forbidden cache namespace: ${key}`);
  }
  if (value && typeof value === 'object') {
    const serialized = JSON.stringify(value).toLowerCase();
    for (const forbidden of FORBIDDEN_PHI_CACHE_KEYS) {
      if (serialized.includes(`"${forbidden}":`)) {
        throw new Error(`PHI cache guard rejected sensitive clinical field (${forbidden}) in cache key ${key}`);
      }
    }
  }
}

function buildRedisClient(url, isAdapter = false) {
  return new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: isAdapter ? null : 2,
    enableOfflineQueue: isAdapter,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });
}

function initRedis() {
  const url = process.env.REDIS_URL || env.REDIS_URL;
  if (!url) {
    return null;
  }
  if (client) return client;
  try {
    client = buildRedisClient(url, false);
    client.on('ready', () => {
      redisConnected = true;
      lastRedisError = null;
    });
    client.on('error', (err) => {
      redisConnected = false;
      lastRedisError = err?.message || 'Redis connection error';
    });
    client.on('close', () => {
      redisConnected = false;
    });
    client.connect().catch((err) => {
      redisConnected = false;
      lastRedisError = err?.message || 'Redis unreachable';
    });
  } catch (err) {
    redisConnected = false;
    lastRedisError = err?.message || 'Redis init error';
  }
  return client;
}

async function attachSocketRedisAdapter(io) {
  const url = process.env.REDIS_URL || env.REDIS_URL;
  if (!url || !io) {
    socketAdapterActive = false;
    return { adapter: 'IN_MEMORY_SINGLE_INSTANCE', active: false };
  }
  try {
    pubClient = buildRedisClient(url, true);
    subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    socketAdapterActive = true;
    return { adapter: 'SOCKETIO_REDIS_ADAPTER', active: true };
  } catch (err) {
    socketAdapterActive = false;
    lastRedisError = err?.message || 'Socket adapter connection failed';
    return { adapter: 'IN_MEMORY_FALLBACK', active: false, error: lastRedisError };
  }
}

async function getCache(key) {
  if (client && redisConnected) {
    try {
      const raw = await client.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      // fall through cleanly
    }
  }
  const hit = memoryCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return hit.value;
}

async function setCache(key, value, ttlSeconds = 300) {
  assertNoPhiInCachePayload(key, value);
  if (client && redisConnected) {
    try {
      await client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
      return true;
    } catch {
      // fallback to process memory
    }
  }
  memoryCache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  return true;
}

async function incrWithDailyTtl(key, ttlSeconds = 86400) {
  if (client && redisConnected) {
    try {
      const count = await client.incr(key);
      if (count === 1) await client.expire(key, ttlSeconds);
      return count;
    } catch {
      // fallback cleanly
    }
  }
  const cur = memoryCache.get(key);
  const nextVal = cur && cur.expiresAt > Date.now() ? Number(cur.value) + 1 : 1;
  memoryCache.set(key, { value: nextVal, expiresAt: Date.now() + ttlSeconds * 1000 });
  return nextVal;
}

async function acquireLock(lockKey, ttlMs = 5000) {
  const token = crypto.randomBytes(12).toString('hex');
  const fullKey = `lock:${lockKey}`;
  if (client && redisConnected) {
    try {
      const res = await client.set(fullKey, token, 'PX', ttlMs, 'NX');
      return res === 'OK' ? { acquired: true, token, mode: 'REDIS_LOCK' } : { acquired: false, token: null, mode: 'REDIS_LOCK' };
    } catch {
      // fallback to in-memory lock
    }
  }
  const existing = memoryLocks.get(fullKey);
  if (existing && existing.expiresAt > Date.now()) {
    return { acquired: false, token: null, mode: 'MEMORY_LOCK' };
  }
  memoryLocks.set(fullKey, { token, expiresAt: Date.now() + ttlMs });
  return { acquired: true, token, mode: 'MEMORY_LOCK' };
}

async function releaseLock(lockKey, token) {
  if (!token) return false;
  const fullKey = `lock:${lockKey}`;
  if (client && redisConnected) {
    try {
      const lua = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
      const deleted = await client.call('EVAL', lua, 1, fullKey, token);
      return deleted === 1;
    } catch {
      // fall through
    }
  }
  const existing = memoryLocks.get(fullKey);
  if (existing && existing.token === token) {
    memoryLocks.delete(fullKey);
    return true;
  }
  return false;
}

async function getRedisStatus() {
  const url = process.env.REDIS_URL || env.REDIS_URL;
  if (!url) {
    return { configured: false, connected: false, mode: 'IN_MEMORY_FALLBACK', socket_adapter_active: false };
  }
  if (client && redisConnected) {
    try {
      const pong = await client.ping();
      return {
        configured: true,
        connected: pong === 'PONG',
        mode: 'REDIS_LIVE',
        socket_adapter_active: socketAdapterActive,
      };
    } catch (err) {
      return {
        configured: true,
        connected: false,
        mode: 'REDIS_UNREACHABLE',
        socket_adapter_active: false,
        error: err.message,
      };
    }
  }
  return {
    configured: true,
    connected: false,
    mode: 'REDIS_FALLBACK_IN_MEMORY',
    socket_adapter_active: socketAdapterActive,
    error: lastRedisError || 'Redis not connected',
  };
}

async function closeRedis() {
  for (const c of [client, pubClient, subClient]) {
    if (c) {
      try {
        await c.quit();
      } catch {
        c.disconnect();
      }
    }
  }
  client = null;
  pubClient = null;
  subClient = null;
  redisConnected = false;
  socketAdapterActive = false;
}

module.exports = {
  initRedis,
  attachSocketRedisAdapter,
  getCache,
  setCache,
  incrWithDailyTtl,
  acquireLock,
  releaseLock,
  assertNoPhiInCachePayload,
  getRedisStatus,
  closeRedis,
};
