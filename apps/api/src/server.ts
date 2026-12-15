import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { getDb } from './db/client.js';
import { checkRedisHealth, closeRedis } from './config/redis.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { recoverInterruptedAutomationExecutions } from './modules/automations/automation.engine.js';

async function bootstrap() {
  if (env.nodeEnv === 'production' && env.requirePostgres) {
    if (
      env.jwtAccessSecret.includes('dev-access-secret') ||
      env.jwtRefreshSecret.includes('dev-refresh-secret')
    ) {
      throw new Error('Refusing to start in production with default development JWT secrets.');
    }
  }
  const db = await getDb();
  await runMigrations(db);
  await seedDatabase(db);

  if (env.requireRedis) {
    const redisStatus = await checkRedisHealth();
    if (redisStatus !== 'connected') {
      throw new Error(`Redis/Valkey connection required (REQUIRE_REDIS=true) but status is '${redisStatus}'.`);
    }
  }

  await recoverInterruptedAutomationExecutions().catch((err) => {
    logger.warn('Startup automation recovery sweep encountered a non-fatal error', {
      error: err instanceof Error ? err.message : String(err),
    });
  });

  const app = createApp();
  const server = app.listen(env.port, env.host, () => {
    logger.info(`ClientSphere API listening on http://${env.host}:${env.port}`, {
      docs: `http://localhost:${env.port}/api/docs`,
      dbMode: db.mode,
      aiProvider: env.aiProvider,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await closeRedis().catch(() => {});
      await db.close().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.error('Failed to start ClientSphere API', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
