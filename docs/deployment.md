# ClientSphere — Production & Zero-Cost (₹0/month) Cloud Deployment Guide

## 1. Zero-Cost Cloud Architecture (₹0/month)

| Component | Platform (Free Tier) | Specs / Limits | Config File |
| --- | --- | --- | --- |
| Next.js 15 Frontend | **Vercel Hobby** | Free HTTPS, global CDN, 100 GB bandwidth | `apps/web/vercel.json` (Root Dir: `apps/web`) |
| Express API + FastAPI Intelligence (Consolidated) | **Render Free Web Service** | 512 MB RAM, 750 free instance hrs/month, auto-HTTPS | `render.yaml`, `Dockerfile.render`, `infra/start-render.sh` |
| PostgreSQL 16 | **Neon Free** | 0.5 GB storage, 191.9 compute hrs/month, TLS (`sslmode=require`) | `database/migrations/001..003` |
| Redis (TLS) | **Upstash Free** | 500,000 commands/month, 256 MB RAM, TLS (`rediss://`) | `apps/api/src/config/redis.ts` |

### Why Express + FastAPI Are Consolidated on Render Free
- Render Free includes **750 free instance hours/month** across the workspace. Running two separate always-on services would consume ~1,440 hrs/month (exceeding the free quota) and incur double cold starts.
- Consolidating Express (`--max-old-space-size=256`, ~85–130 MB RSS) and FastAPI (`uvicorn --workers 1`, ~45–75 MB RSS) in `Dockerfile.render` totals **~150–230 MB RSS**, fitting safely within Render's 512 MB RAM with >280 MB headroom.

## 2. Database Migration & Seeding Procedure (Neon PostgreSQL)
- On container boot (`apps/api/dist/server.js`), ClientSphere runs idempotent SQL migrations (`_schema_migrations` tracking table) for `001_core_crm.sql`, `002_imports_automation_integrations.sql`, and `003_ai_rag_agents.sql`, followed by idempotent synthetic seed data (`acme-enterprise` and `globex-industries`).
- Setting `REQUIRE_POSTGRES=true` in Render guarantees the backend fails fast if Neon is misconfigured rather than falling back to ephemeral PGlite.
- `PG_CONNECT_TIMEOUT_MS=15000` and `PG_POOL_MAX=8` accommodate Neon Free cold-start wake-ups safely.

## 3. Upstash Redis TLS Safeguard
- `apps/api/src/config/redis.ts` connects lazily over `rediss://` TLS without aggressive idle BullMQ polling loops, keeping command usage under 1% of Upstash Free's 500,000 commands/month quota.

## 4. Exact Zero-Cost Deployment Sequence
1. **Neon Free**: Create project (`PostgreSQL 16`) -> copy Pooled Connection String (`postgresql://...?sslmode=require`).
2. **Upstash Free**: Create Redis database (choose **Free** plan, no credit card) -> copy TLS Redis URI (`rediss://default:...@...upstash.io:6379`).
3. **Render Free**: New Blueprint (`render.yaml`) or Docker Web Service (`Dockerfile.render`, plan **Free**) -> set `DATABASE_URL`, `REDIS_URL`, `CORS_ORIGIN` (initially placeholder, updated after Step 4) -> wait for `/health` & `/ready` (`{"status":"ready","database":"postgres","redis":"connected"}`).
4. **Vercel Hobby**: Import GitHub repo -> set **Root Directory** = `apps/web` -> set `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com/api/v1` -> Deploy.
5. **Finalize CORS**: Update `CORS_ORIGIN` in Render to your exact Vercel URL (`https://<your-app>.vercel.app`) and redeploy/restart.
6. **Verify Live Deployment**: Check `https://<your-render-service>.onrender.com/ready`, open `https://<your-app>.vercel.app/login`, sign in with `admin@acme.clientsphere.demo` / `Password123!`.

## 5. Self-Hosted Docker Compose Stack (Local / VM)
- `docker-compose.yml` defines PostgreSQL 16, Redis 7, FastAPI Intelligence, Express API, and Next.js Web on an isolated bridge network (`clientsphere-internal`) with health checks, non-root users, persistent volumes, and memory limits.
- `infra/nginx.conf` provides TLS 1.2/1.3 termination, HSTS, and reverse proxying for `/api/` and `/`.
- `infra/backup-restore.sh` provides compressed `pg_dump` backups and verified `psql` restore commands.

## 6. Prompt & Model Rollback
1. Set `AI_PROMPT_VERSION` to the previous approved version in environment configuration or toggle `is_active` in `prompt_versions`.
2. In case of upstream LLM outage or cost spike, set `AI_PROVIDER=mock` or `AI_ENABLED=false` to preserve 100% of core CRM functionality.
