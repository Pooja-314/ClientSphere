import { describe, it, expect, afterEach } from 'vitest';
import {
  buildRedisOptions,
  BULLMQ_LOW_MEMORY_DEFAULTS,
  checkRedisHealth,
  closeRedis,
  getRedisClient,
} from '../config/redis.js';
import { resetDbForTests } from '../db/client.js';
import { seedDatabase } from '../db/seed.js';
import { recoverInterruptedAutomationExecutions } from '../modules/automations/automation.engine.js';

describe('Render Key Value (Valkey 8) & External Redis TLS Compatibility', () => {
  const origRedisUrl = process.env.REDIS_URL;
  const origRequireRedis = process.env.REQUIRE_REDIS;

  afterEach(async () => {
    await closeRedis();
    if (origRedisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = origRedisUrl;
    if (origRequireRedis === undefined) delete process.env.REQUIRE_REDIS;
    else process.env.REQUIRE_REDIS = origRequireRedis;
  });

  it('does NOT force TLS for Render internal redis:// URLs', () => {
    const opts = buildRedisOptions('redis://red-example-internal:6379');
    expect(opts.tls).toBeUndefined();
    expect(opts.enableReadyCheck).toBe(true);
    expect(opts.maxRetriesPerRequest).toBe(2);
    expect(typeof opts.retryStrategy).toBe('function');
    expect(opts.retryStrategy!(1)).toBe(250);
    expect(opts.retryStrategy!(50)).toBe(5000);
  });

  it('preserves strict CA certificate verification for external rediss:// URLs', () => {
    const opts = buildRedisOptions('rediss://default:secret@example.upstash.io:6379');
    expect(opts.tls).toBeDefined();
    expect((opts.tls as { rejectUnauthorized?: boolean }).rejectUnauthorized).toBe(true);
  });

  it('configures BullMQ-compatible maxRetriesPerRequest=null and 25 MB memory-bounded job pruning', () => {
    const opts = buildRedisOptions('redis://red-example-internal:6379', { forBullMq: true });
    expect(opts.maxRetriesPerRequest).toBeNull();
    expect(opts.tls).toBeUndefined();
    expect(BULLMQ_LOW_MEMORY_DEFAULTS.removeOnComplete.count).toBeLessThanOrEqual(50);
    expect(BULLMQ_LOW_MEMORY_DEFAULTS.removeOnFail.count).toBeLessThanOrEqual(100);
  });

  it('refuses silent in-memory fallback when REQUIRE_REDIS=true', async () => {
    process.env.REDIS_URL = 'memory';
    process.env.REQUIRE_REDIS = 'true';

    expect(() => getRedisClient()).toThrow(/REQUIRE_REDIS=true/);
    const status = await checkRedisHealth();
    expect(status).toBe('degraded');
  });

  it('recovers interrupted automation executions idempotently from PostgreSQL after a restart', async () => {
    const db = await resetDbForTests();
    const { acmeOrgId } = await seedDatabase(db);

    const ruleRes = await db.query<{ id: string }>(
      'SELECT id FROM automation_rules WHERE organization_id = $1 LIMIT 1',
      [acmeOrgId]
    );
    const leadRes = await db.query<{ id: string }>(
      'SELECT id FROM leads WHERE organization_id = $1 LIMIT 1',
      [acmeOrgId]
    );

    const inserted = await db.query<{ id: string }>(
      `INSERT INTO automation_executions (
        organization_id, rule_id, trigger_event_id, entity_type, entity_id,
        status, attempt_count, max_attempts, depth
      ) VALUES ($1, $2, 'restart-recovery-test-001', 'lead', $3, 'retrying', 1, 3, 0)
      RETURNING id`,
      [acmeOrgId, ruleRes.rows[0].id, leadRes.rows[0].id]
    );

    const first = await recoverInterruptedAutomationExecutions();
    expect(first.recovered).toBe(1);
    expect(first.failed).toBe(0);

    const row = await db.query<{ status: string }>(
      'SELECT status FROM automation_executions WHERE id = $1',
      [inserted.rows[0].id]
    );
    expect(row.rows[0].status).toBe('completed');

    // Second sweep must be an idempotent no-op
    const second = await recoverInterruptedAutomationExecutions();
    expect(second.recovered).toBe(0);
    expect(second.failed).toBe(0);
  }, 15000);
});
