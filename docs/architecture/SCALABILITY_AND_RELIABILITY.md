# ClientSphere — Scalability & Reliability

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

---

## 1. Health, Readiness & Graceful Shutdown **[Implemented]**

**Source**: `apps/api/src/app.ts`, `apps/api/src/server.ts`, `infra/start-render.sh`, `services/intelligence/app/main.py`

| Probe | Endpoint | Behavior |
|---|---|---|
| **API Liveness** | `GET /health` | Returns `200 { status: "ok", service: "clientsphere-api", timestamp }` with zero external I/O so Render does not kill the process during transient Neon wakeups. |
| **API Readiness** | `GET /ready` | Runs PostgreSQL `SELECT 1` and Redis `PING` (`checkRedisHealth()`). Returns `503 not_ready` if DB fails or if `REQUIRE_REDIS=true` and Redis is not `connected`. |
| **FastAPI Liveness/Readiness** | `GET /health`, `GET /ready` on `127.0.0.1:8000` | Verified on container startup by `infra/start-render.sh`. |
| **Graceful Shutdown** | `SIGTERM` / `SIGINT` | `server.ts` stops accepting HTTP requests (`server.close`), flushes and quits `ioredis` (`closeRedis()`), closes `pg.Pool` (`db.close()`), and enforces a 10-second hard timeout fallback. |

---

## 2. Database Connection Pooling & Neon Resilience **[Implemented]**

**Source**: `apps/api/src/db/client.ts`, `render.yaml`

- **Bounded Pool**: `PG_POOL_MAX=8` (default 10 locally) prevents exhausting Neon Free's connection ceiling while handling concurrent dashboard queries (`Promise.all` executes scoped analytics queries in parallel).
- **Cold-Start Tolerance**: `PG_CONNECT_TIMEOUT_MS=15000` (15 seconds) accommodates Neon Free compute auto-suspend wakeups (~1–3s) without failing requests.
- **Idle Reaping**: `idleTimeoutMillis: 30000` returns unused connections promptly so Neon can scale to zero when idle.
- **TLS Enforcement**: Automatically enables `ssl: { rejectUnauthorized: true }` whenever `DATABASE_URL` includes `sslmode=require` or `neon.tech`.
- **Fail-Fast Production Guard**: `REQUIRE_POSTGRES=true` throws on startup if PostgreSQL is unreachable, preventing accidental data loss in an ephemeral PGlite fallback.

---

## 3. Redis/Valkey Reconnection & PostgreSQL-Backed Automation Recovery **[Implemented]**

**Source**: `apps/api/src/config/redis.ts`, `apps/api/src/modules/automations/automation.engine.ts`, `apps/api/src/server.ts`

```mermaid
flowchart LR
    Boot["API Startup (server.ts)"] --> DB["Connect Neon PostgreSQL\nRun Migrations + Seed"]
    DB --> KV["Verify Valkey Health\nREQUIRE_REDIS=true -> PING"]
    KV --> Sweep["recoverInterruptedAutomationExecutions()\nQuery automation_executions WHERE status IN ('queued','retrying')"]
    Sweep --> Exec["Re-execute up to 25 interrupted rows\nattempt_count < max_attempts & active rule"]
    Exec --> Listen["Listen on $PORT"]
```

- **Bounded Reconnection**: `ioredis` `retryStrategy` uses `Math.min(times * 250, 5000)` ms—recovering automatically after Render Valkey restarts without tight CPU spin loops.
- **Zero-Polling Memory Hygiene**: No idle polling loops or BullMQ workers constantly hammer the 25 MB Render Free Valkey instance. `BULLMQ_LOW_MEMORY_DEFAULTS` (`removeOnComplete: { count: 50, age: 3600 }`, `removeOnFail: { count: 100, age: 86400 }`) is exported for future queue adoption.
- **Authoritative State in PostgreSQL**: Because Render Free Key Value has **no disk persistence**, all durable workflow state (`automation_executions`), import state (`import_jobs`), idempotency (`idempotency_keys`), and agent approvals (`ai_approvals`) live in PostgreSQL.
- **Startup Recovery**: `recoverInterruptedAutomationExecutions()` runs on API boot to idempotently complete interrupted `queued`/`retrying` automation executions (verified by `apps/api/src/__tests__/redis_valkey.test.ts`).

---

## 4. Free-Tier Constraints & Bottlenecks

| Component | Free-Tier Ceiling | Operational Impact |
|---|---|---|
| **Render Free Web Service** | 512 MB RAM, 0.1 shared CPU, 750 hrs/mo, 15m idle spin-down | First request after 15 minutes of inactivity incurs a ~30–60s cold start. Single instance only (no horizontal auto-scaling). |
| **Render Free Key Value (Valkey 8)** | 25 MB RAM, ephemeral (no RDB/AOF persistence) | Restart wipes cache; cannot store authoritative business state or large queues. |
| **Neon Free PostgreSQL** | 0.5 GB storage, auto-suspend after 5m idle | First query after idle pauses ~1–3s while compute wakes up. |
| **Vercel Hobby** | 100 GB bandwidth/mo, 10s serverless function timeout | Frontend is static/client-rendered and calls Render directly, avoiding Vercel serverless timeout limits on API calls. |
| **In-Process RAG Cosine Scan** | Node.js linear scan over org chunks | Fast for hundreds/thousands of chunks per tenant; will require `pgvector` HNSW indexing at 100k+ chunks. |

---

## 5. Backup & Disaster Recovery

- **Scripted Backup/Restore (`infra/backup-restore.sh`)** **[Implemented for Self-Hosted / Docker]**: Provides `pg_dump` / `pg_restore` operational commands for local or self-hosted PostgreSQL instances.
- **Neon Point-in-Time / Branching** **[Platform Capability]**: Neon Free provides built-in database branching and short-window history restore via the Neon console.
- **Automated Off-Site Scheduled Backups** **[Planned]**: Scheduled encrypted `pg_dump` exports to object storage (e.g., S3/R2) are recommended before storing real customer PII.

---

## 6. Horizontal Scaling Roadmap **[Planned]**

When transitioning beyond the ₹0/month portfolio/demo tier to paid enterprise workloads:

1. **Decouple Express and FastAPI** into separate auto-scaling services behind a load balancer (removing the single-container 512 MB memory ceiling).
2. **Activate Distributed BullMQ Workers** backed by persistent Redis/Valkey for asynchronous CSV imports, scheduled/delayed automation actions, and webhook retries.
3. **Redis-Backed Rate Limiting & Session Cache** to enforce consistent rate limits across multiple Express replicas.
4. **Migrate RAG Embeddings to `pgvector`** with HNSW indexes and real embedding models (`text-embedding-3-small` or open-weights equivalent) when knowledge corpora grow beyond tens of thousands of chunks.
5. **External Observability**: Export structured JSON logs and correlation IDs to OpenTelemetry / Sentry / Grafana Cloud.
