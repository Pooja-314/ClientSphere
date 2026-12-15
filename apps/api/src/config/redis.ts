import { Redis, RedisOptions } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

let redisClient: Redis | null = null;

/**
 * Builds ioredis connection options for both internal plaintext Redis/Valkey URLs
 * (e.g. Render Key Value `redis://...`) and external TLS URLs (`rediss://...`).
 * - Never forces TLS for `redis://`.
 * - Preserves CA certificate verification (`rejectUnauthorized: true`) for `rediss://` by default.
 * - Uses bounded exponential backoff for safe reconnects after Valkey restarts.
 */
export function buildRedisOptions(
  url: string,
  options?: { forBullMq?: boolean }
): RedisOptions {
  const isTls = url.startsWith('rediss://');
  const base: RedisOptions = {
    // BullMQ requires maxRetriesPerRequest: null for blocking commands
    maxRetriesPerRequest: options?.forBullMq ? null : 2,
    enableReadyCheck: true,
    lazyConnect: !options?.forBullMq,
    connectTimeout: 8000,
    retryStrategy(times: number) {
      // Bounded backoff up to 5s; reconnects safely after Valkey restarts
      return Math.min(times * 250, 5000);
    },
    ...(isTls
      ? { tls: { rejectUnauthorized: process.env.REDIS_TLS_REJECT_UNAUTHORIZED !== 'false' } }
      : {}),
  };
  return base;
}

/**
 * Memory-bounded BullMQ default job options tailored for Render Free Key Value (25 MB RAM, no persistence).
 * Authoritative state is always stored in PostgreSQL (`automation_executions`, `import_jobs`, `ai_approvals`).
 */
export const BULLMQ_LOW_MEMORY_DEFAULTS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 2000 },
  removeOnComplete: { count: 50, age: 3600 },
  removeOnFail: { count: 100, age: 86400 },
};

export function getRedisClient(): Redis | null {
  const url = process.env.REDIS_URL ?? env.redisUrl;
  const requireRedis = process.env.REQUIRE_REDIS === 'true' || env.requireRedis;

  if (!url || url === 'memory') {
    if (requireRedis) {
      throw new Error('REDIS_URL is required when REQUIRE_REDIS=true; refusing in-memory substitute.');
    }
    return null;
  }

  if (redisClient) return redisClient;

  redisClient = new Redis(url, buildRedisOptions(url, { forBullMq: false }));

  redisClient.on('error', (err) => {
    logger.warn('Redis connection error', { error: err.message });
  });
  redisClient.on('reconnecting', (delayMs: number) => {
    logger.warn('Redis reconnecting', { delayMs });
  });
  redisClient.on('ready', () => {
    logger.info('Redis/Valkey connection ready', { tls: url.startsWith('rediss://') });
  });

  return redisClient;
}

export async function checkRedisHealth(): Promise<'connected' | 'memory' | 'degraded'> {
  const url = process.env.REDIS_URL ?? env.redisUrl;
  const requireRedis = process.env.REQUIRE_REDIS === 'true' || env.requireRedis;

  if (!url || url === 'memory') {
    return requireRedis ? 'degraded' : 'memory';
  }

  try {
    const client = getRedisClient();
    if (!client) return requireRedis ? 'degraded' : 'memory';
    if (client.status === 'wait') await client.connect();
    const pong = await client.ping();
    return pong === 'PONG' ? 'connected' : 'degraded';
  } catch {
    return 'degraded';
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => {});
    redisClient = null;
  }
}
