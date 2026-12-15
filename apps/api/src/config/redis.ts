import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

let redisClient: Redis | null = null;

/**
 * Creates a lazy, TLS-ready Redis client compatible with both local Redis (redis://)
 * and Upstash Free Redis (rediss://). Avoids idle BullMQ polling loops so Upstash Free
 * monthly command limits (500k/month) are never exhausted.
 */
export function getRedisClient(): Redis | null {
  if (!env.redisUrl || env.redisUrl === 'memory') return null;
  if (redisClient) return redisClient;

  const isTls = env.redisUrl.startsWith('rediss://');
  redisClient = new Redis(env.redisUrl, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
    connectTimeout: 8000,
    ...(isTls ? { tls: { rejectUnauthorized: process.env.REDIS_TLS_REJECT_UNAUTHORIZED !== 'false' } } : {}),
  });

  redisClient.on('error', (err) => {
    logger.warn('Redis connection warning', { error: err.message });
  });

  return redisClient;
}

export async function checkRedisHealth(): Promise<'connected' | 'memory' | 'degraded'> {
  if (!env.redisUrl || env.redisUrl === 'memory') return 'memory';
  const client = getRedisClient();
  if (!client) return 'memory';
  try {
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
