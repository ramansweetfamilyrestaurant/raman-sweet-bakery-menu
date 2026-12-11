import rateLimit, { MemoryStore, ipKeyGenerator } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import Redis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

let redisClient = null;
let isRedisAvailable = false;
let redisGeneration = 0;

// Optional Distributed Redis Shared Store Initialization
if (process.env.REDIS_URL) {
  try {
    redisClient = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 4000,
      lazyConnect: true,
      enableOfflineQueue: false
    });

    redisClient.on('ready', () => {
      isRedisAvailable = true;
      console.log('⚡ [DISTRIBUTED RATE LIMITER] Connected to Redis shared store.');
    });

    redisClient.on('close', () => {
      isRedisAvailable = false;
      redisGeneration += 1;
    });

    redisClient.on('error', (err) => {
      isRedisAvailable = false;
      redisGeneration += 1;
      console.warn('⚠️ [DISTRIBUTED RATE LIMITER] Redis connection notice (fallback to MemoryStore):', err.message);
    });

    redisClient.connect().catch((err) => {
      isRedisAvailable = false;
      redisGeneration += 1;
      console.warn('⚠️ [DISTRIBUTED RATE LIMITER] Redis initial connection failed (using MemoryStore fallback):', err.message);
    });
  } catch (err) {
    isRedisAvailable = false;
    console.warn('⚠️ [DISTRIBUTED RATE LIMITER] Redis init notice:', err.message);
  }
}

/**
 * Returns an adaptive Redis-backed store when REDIS_URL is configured (lazily switching
 * from per-process MemoryStore to RedisStore once the async Redis connection becomes ready),
 * or undefined when REDIS_URL is unset.
 */
export function getRateLimitStore(prefix = 'rl:') {
  if (!redisClient) return undefined;

  const fallbackStore = new MemoryStore();
  let redisStore = null;
  let redisInitPromise = null;
  let storeGeneration = -1;
  let storedOptions = null;

  const resetRedisStore = () => {
    redisStore = null;
    redisInitPromise = null;
    storeGeneration = -1;
  };

  const getActiveStore = async () => {
    if (!isRedisAvailable || !redisClient || redisClient.status !== 'ready') {
      return fallbackStore;
    }

    if (!redisStore || storeGeneration !== redisGeneration) {
      const candidate = new RedisStore({
        sendCommand: (...args) => redisClient.call(...args),
        prefix: `touchqr:${prefix}`
      });
      const currentGen = redisGeneration;
      const initPromise = (storedOptions && typeof candidate.init === 'function')
        ? Promise.resolve(candidate.init(storedOptions))
        : Promise.resolve();

      redisStore = candidate;
      storeGeneration = currentGen;
      redisInitPromise = initPromise;

      try {
        await initPromise;
      } catch (err) {
        if (redisStore === candidate) resetRedisStore();
        return fallbackStore;
      }
    } else if (redisInitPromise) {
      try {
        await redisInitPromise;
      } catch {
        resetRedisStore();
        return fallbackStore;
      }
    }

    return redisStore || fallbackStore;
  };

  return {
    localKeys: false,
    prefix: `touchqr:${prefix}`,
    init(options) {
      storedOptions = options;
      if (typeof fallbackStore.init === 'function') fallbackStore.init(options);
      if (redisStore && typeof redisStore.init === 'function') {
        const currentStore = redisStore;
        redisInitPromise = Promise.resolve(currentStore.init(options)).catch(() => {
          if (redisStore === currentStore) resetRedisStore();
        });
      }
    },
    async get(key) {
      try {
        const store = await getActiveStore();
        if (typeof store.get === 'function') return await store.get(key);
        return typeof fallbackStore.get === 'function' ? fallbackStore.get(key) : undefined;
      } catch {
        return typeof fallbackStore.get === 'function' ? fallbackStore.get(key) : undefined;
      }
    },
    async increment(key) {
      try {
        const store = await getActiveStore();
        return await store.increment(key);
      } catch {
        resetRedisStore();
        return fallbackStore.increment(key);
      }
    },
    async decrement(key) {
      try {
        const store = await getActiveStore();
        return await store.decrement(key);
      } catch {
        resetRedisStore();
        return fallbackStore.decrement(key);
      }
    },
    async resetKey(key) {
      try {
        const store = await getActiveStore();
        return await store.resetKey(key);
      } catch {
        resetRedisStore();
        return fallbackStore.resetKey(key);
      }
    },
    async resetAll() {
      try {
        const store = await getActiveStore();
        if (typeof store.resetAll === 'function') return await store.resetAll();
      } catch {
        resetRedisStore();
      }
      if (typeof fallbackStore.resetAll === 'function') return fallbackStore.resetAll();
    }
  };
}

/**
 * Custom 429 response handler that logs coarse diagnostic information safely
 * without leaking sensitive credentials, tokens, or internal infrastructure details.
 */
function createRateLimitHandler(customMessage) {
  return (req, res, next, options) => {
    const retryAfterSec = Math.ceil(options.windowMs / 1000);
    console.warn(`⚠️ [RATE LIMIT EXCEEDED] Path: ${req.path || '/'} | Client IP: ${req.ip} | Retry After: ${retryAfterSec}s`);
    
    res.setHeader('Retry-After', retryAfterSec);
    res.status(429).json(options.message);
  };
}

export function closeRateLimiterRedis() {
  if (!redisClient) return Promise.resolve();
  try {
    return redisClient.quit().catch(() => {
      try { redisClient.disconnect(); } catch {}
    });
  } catch {
    return Promise.resolve();
  }
}

/**
 * Scoped key generator that binds rate limiting to scopeName + restaurant slug + IPv4/IPv6-subnet client IP
 * Prevents cross-tenant rate limit exhaustion and IPv6 /64 address-rotation bypasses
 */
export function createScopedKeyGenerator(scopeName = 'default') {
  return (req) => {
    const rawSlug = req.body?.slug || req.query?.slug || req.params?.slug || req.hostname || 'global';
    const slug = String(rawSlug)
      .toLowerCase()
      .trim()
      .replace(/-menu$/, '')
      .substring(0, 50) || 'global';
    const rawIp = req.ip || req.connection?.remoteAddress || '127.0.0.1';
    const clientIp = typeof ipKeyGenerator === 'function' ? ipKeyGenerator(rawIp) : rawIp;
    return `${scopeName}:${slug}:${clientIp}`;
  };
}

/**
 * 1b. Public Tracking / Presence Poll Rate Limiter
 * Generous for 1s active-order/presence polling on shared Wi-Fi: 180 req/min per scoped IP/tenant
 */
export const publicTrackingRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: createScopedKeyGenerator('pub_track'),
  store: getRateLimitStore('pub_track:'),
  message: { error: 'Too many tracking requests. Please slow down polling slightly.' },
  handler: createRateLimitHandler({ error: 'Too many tracking requests. Please slow down polling slightly.' })
});

/**
 * 1. Single-Use Auth Code Exchange Rate Limiter
 * Strict: 10 requests per IP per 5 minutes
 */
export const authExchangeRateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: getRateLimitStore('auth_exch:'),
  message: { error: 'Too many authentication code exchange requests. Please try again later.' },
  handler: createRateLimitHandler({ error: 'Too many authentication code exchange requests. Please try again later.' })
});

/**
 * 2. Admin Login Rate Limiter
 * Protection: 10 attempts per IP per 15 minutes
 */
export const adminLoginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: getRateLimitStore('admin_login:'),
  message: { error: 'Too many login attempts. Please try again later.' },
  handler: createRateLimitHandler({ error: 'Too many login attempts. Please try again later.' })
});

/**
 * 3. Master SuperAdmin Login Rate Limiter
 * Strict: 5 attempts per IP per 15 minutes
 */
export const superAdminLoginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: getRateLimitStore('super_login:'),
  message: { error: 'Too many SuperAdmin login attempts. Please try again later.' },
  handler: createRateLimitHandler({ error: 'Too many SuperAdmin login attempts. Please try again later.' })
});

/**
 * 4. Self-Service Registration & Payment Setup Rate Limiter
 * Moderate: 15 requests per IP per 15 minutes
 */
export const registrationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: getRateLimitStore('reg_setup:'),
  message: { error: 'Too many registration attempts. Please try again later.' },
  handler: createRateLimitHandler({ error: 'Too many registration attempts. Please try again later.' })
});

/**
 * 5. Customer Location Verification Rate Limiter
 * Protection against location verification spam & QR token brute forcing
 * Generous for shared restaurant Wi-Fi: 30 requests per IP per restaurant per 5 minutes
 */
export const locationVerifyRateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: createScopedKeyGenerator('loc_verify'),
  store: getRateLimitStore('loc_verify:'),
  message: { error: 'Too many location verification requests. Please wait a moment and try again.' },
  handler: createRateLimitHandler({ error: 'Too many location verification requests. Please wait a moment and try again.' })
});

/**
 * 6. Direct Table Order Creation Rate Limiter
 * Protection against automated order submission spam & brute-force replay
 * Generous for shared restaurant Wi-Fi: 25 requests per IP per restaurant per 5 minutes
 */
export const orderCreationRateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: createScopedKeyGenerator('order_create'),
  store: getRateLimitStore('order_create:'),
  message: { error: 'Too many order requests. Please wait a moment before trying again.' },
  handler: createRateLimitHandler({ error: 'Too many order requests. Please wait a moment before trying again.' })
});

/**
 * 7. Customer Waiter / Service Request Rate Limiter
 * Protection against waiter call bell spamming
 * Limit: 12 requests per IP per restaurant per 5 minutes
 */
export const serviceRequestRateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: createScopedKeyGenerator('svc_req'),
  store: getRateLimitStore('svc_req:'),
  message: { error: 'Too many service requests. Please wait a moment before calling staff again.' },
  handler: createRateLimitHandler({ error: 'Too many service requests. Please wait a moment before calling staff again.' })
});

/**
 * 8. Kitchen Display System (KDS) PIN Verification Rate Limiter
 * Protection against PIN brute-forcing
 * Limit: 10 attempts per IP per restaurant per 15 minutes
 */
export const kdsPinRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: createScopedKeyGenerator('kds_pin'),
  store: getRateLimitStore('kds_pin:'),
  message: { error: 'TOO_MANY_PIN_ATTEMPTS', message: 'Too many KDS PIN attempts. Please wait 15 minutes and try again.' },
  handler: createRateLimitHandler({ error: 'TOO_MANY_PIN_ATTEMPTS', message: 'Too many KDS PIN attempts. Please wait 15 minutes and try again.' })
});

/**
 * Guard middleware that enforces distributed rate limiting configuration in production.
 * If REQUIRE_DISTRIBUTED_RATE_LIMIT=true is explicitly configured and REDIS_URL is absent,
 * it fails closed with an explicit 503 configuration error.
 * In standard production deployments without an external Redis instance, it logs a notice
 * and falls back gracefully to in-memory rate limiting so legitimate admin tickets are not blocked.
 */
export function enforceDistributedRateLimitGuard(scope = 'support_ticket') {
  return (req, res, next) => {
    const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
    const isStrictRequired = process.env.REQUIRE_DISTRIBUTED_RATE_LIMIT === 'true';

    if (isProduction && !process.env.REDIS_URL && isStrictRequired) {
      console.error(`❌ [DISTRIBUTED RATE LIMIT ERROR] Scope '${scope}' requires REDIS_URL in production for multi-instance serverless rate limiting.`);
      return res.status(503).json({
        error: 'RATE_LIMITER_CONFIGURATION_ERROR',
        code: 'RATE_LIMITER_CONFIGURATION_ERROR',
        message: 'Service temporarily unavailable: Distributed rate limiting shared store is not configured for production.'
      });
    }

    if (isProduction && !process.env.REDIS_URL) {
      console.warn(`⚠️ [RATE LIMIT NOTICE] Scope '${scope}' running with local in-memory store in production (REDIS_URL not configured).`);
    }

    next();
  };
}

const isProductionEnv = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';

/**
 * 9. Support Ticket Creation Rate Limiter
 * Protection against automated ticket creation spam
 * Limit: 15 requests per IP per 5 minutes (elevated in test mode)
 */
const innerTicketCreateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: getRateLimitStore('tkt_create:'),
  message: { error: 'TOO_MANY_TICKETS', message: 'Too many support ticket submissions. Please wait a few minutes before submitting another request.' },
  handler: createRateLimitHandler({ error: 'TOO_MANY_TICKETS', message: 'Too many support ticket submissions. Please wait a few minutes before submitting another request.' })
});

export const supportTicketCreateRateLimiter = [
  enforceDistributedRateLimitGuard('tkt_create'),
  innerTicketCreateLimiter
];

/**
 * 10. Support Ticket Message Reply Rate Limiter
 * Protection against ticket thread reply flooding
 * Limit: 30 replies per IP per 5 minutes (elevated in test mode)
 */
const innerTicketReplyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: getRateLimitStore('tkt_reply:'),
  message: { error: 'TOO_MANY_REPLIES', message: 'Too many messages sent. Please wait a moment before sending another reply.' },
  handler: createRateLimitHandler({ error: 'TOO_MANY_REPLIES', message: 'Too many messages sent. Please wait a moment before sending another reply.' })
});

export const supportTicketReplyRateLimiter = [
  enforceDistributedRateLimitGuard('tkt_reply'),
  innerTicketReplyLimiter
];

/**
 * 11. AI Review Reply Generation Rate Limiter
 * Protection against tenant/IP abuse of external LLM API quota
 * Limit: 25 requests per restaurant/IP per 5 minutes (elevated in test mode)
 */
const innerAiReviewReplyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => {
    const rawIp = req.ip || req.connection?.remoteAddress || '127.0.0.1';
    const safeIp = typeof ipKeyGenerator === 'function' ? ipKeyGenerator(rawIp) : rawIp;
    return `ai_review:${req.user?.restaurant_id || safeIp || 'anonymous'}`;
  },
  store: getRateLimitStore('ai_review:'),
  message: { error: 'TOO_MANY_AI_REQUESTS', message: 'Too many AI review reply requests. Please wait a few minutes before generating more.' },
  handler: createRateLimitHandler({ error: 'TOO_MANY_AI_REQUESTS', message: 'Too many AI review reply requests. Please wait a few minutes before generating more.' })
});

export const aiReviewReplyRateLimiter = [
  enforceDistributedRateLimitGuard('ai_review_reply'),
  innerAiReviewReplyLimiter
];

/**
 * 12. Public Customer AI Review Draft Rate Limiter
 * Protects server-side Gemini quota from public endpoint abuse
 * Limit: 5 requests per IP per 1 hour (elevated in test mode)
 */
const innerPublicAiReviewDraftLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: process.env.NODE_ENV === 'test' ? 1000 : 5,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => {
    const rawIp = req.ip || req.connection?.remoteAddress || '127.0.0.1';
    const safeIp = typeof ipKeyGenerator === 'function' ? ipKeyGenerator(rawIp) : rawIp;
    return `pub_ai_rev:${safeIp || 'anonymous'}`;
  },
  store: getRateLimitStore('pub_ai_rev:'),
  message: { error: 'TOO_MANY_AI_REQUESTS', message: 'You have reached the hourly limit for AI review drafts. You can still write your review below.' },
  handler: createRateLimitHandler({ error: 'TOO_MANY_AI_REQUESTS', message: 'You have reached the hourly limit for AI review drafts. You can still write your review below.' })
});

export const publicAiReviewDraftRateLimiter = [
  enforceDistributedRateLimitGuard('pub_ai_rev'),
  innerPublicAiReviewDraftLimiter
];
