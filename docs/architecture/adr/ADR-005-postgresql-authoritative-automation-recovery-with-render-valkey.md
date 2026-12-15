# ADR-005: PostgreSQL-Authoritative Automation Recovery with Ephemeral Render Valkey

- **Status**: Accepted
- **Provenance**: Recorded Infrastructure Decision

## Context

The production architecture connects to **Render Free Key Value (Valkey 8)** in Singapore using an internal plaintext `redis://` URL. Render Free Key Value is capped at **25 MB RAM** and provides **no disk persistence** (restarts wipe all keys).

## Problem

Storing authoritative workflow automation state or long-lived delayed jobs solely in an ephemeral 25 MB Valkey instance would risk silent job loss on restarts and OOM evictions under load. Additionally, forcing TLS on Render's internal `redis://` URL would break connectivity, while disabling TLS verification globally would weaken external `rediss://` (e.g., Upstash) security.

## Decision

1. Update `apps/api/src/config/redis.ts` (`buildRedisOptions`) to enable TLS with strict CA verification (`rejectUnauthorized: true`) **only** for `rediss://` URLs, leave internal `redis://` plaintext, use bounded reconnect backoff (`Math.min(times * 250, 5000)`), and enforce `REQUIRE_REDIS=true` in production without silent memory fallback.
2. Keep **PostgreSQL** (`automation_executions`) as the authoritative durable store for workflow state, and run an idempotent startup recovery sweep (`recoverInterruptedAutomationExecutions()` in `apps/api/src/modules/automations/automation.engine.ts`) on API boot to resume `queued`/`retrying` rows with remaining attempts.

## Alternatives Considered

1. **Always-On BullMQ Workers Polling Render Free Valkey**: Rejected because idle BullMQ polling and job metadata can pressure the 25 MB memory cap and lose delayed/queued jobs on ephemeral Valkey restarts.
2. **Removing Redis/Valkey Entirely**: Rejected to preserve Redis readiness infrastructure and future BullMQ extensibility (`BULLMQ_LOW_MEMORY_DEFAULTS`).

## Reasons for Selection

- Guarantees zero silent loss of automation state even if Render Valkey restarts.
- Supports both Render internal `redis://` and external `rediss://` TLS providers cleanly.
- Verified with dedicated automated tests (`apps/api/src/__tests__/redis_valkey.test.ts`).

## Advantages

- Durable, auditable, idempotent recovery backed by PostgreSQL ACID semantics.
- Minimal memory footprint on the 25 MB Valkey instance.

## Disadvantages

- Delayed automation actions (`schedule_delayed_action`) are currently recorded with a `scheduledFor` timestamp rather than dispatched by a distributed timer worker.

## Consequences

- When upgrading to persistent Redis/Valkey, BullMQ queues can be enabled using the already-defined `BULLMQ_LOW_MEMORY_DEFAULTS` and `buildRedisOptions(url, { forBullMq: true })`.
