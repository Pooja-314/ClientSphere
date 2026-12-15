# ClientSphere — Deployment Architecture

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

---

## 1. Zero-Cost Production Cloud Topology (₹0/month) **[Implemented]**

ClientSphere's production infrastructure is engineered to run entirely on free-tier managed cloud services without paid plans or billing upgrades:

| Component | Platform & Tier | Region / Limits | Configuration Source |
|---|---|---|---|
| **Next.js 15 Frontend** | **Vercel Hobby** (Free) | Global Edge / Serverless | `apps/web/vercel.json`, `apps/web/next.config.ts` |
| **Express API + FastAPI Intelligence** | **Render Free Web Service** (Docker) | **Singapore** (`region: singapore`), 512 MB RAM, 0.1 CPU, spins down after 15m idle | `render.yaml`, `Dockerfile.render`, `infra/start-render.sh` |
| **PostgreSQL 16 Database** | **Neon Free** | Pooled TLS connection (`sslmode=require`), 0.5 GB storage | `apps/api/src/db/client.ts` |
| **Redis / Valkey 8** | **Render Free Key Value** | **Singapore**, 25 MB RAM, no disk persistence, internal `redis://` | `apps/api/src/config/redis.ts` |
| **CI/CD & Quality Gates** | **GitHub Actions** | `ubuntu-latest` (4 parallel/staged jobs) | `.github/workflows/ci.yml` |

### Production Deployment & Container Startup Diagram

```mermaid
flowchart TB
    GH["GitHub: Pooja-314/ClientSphere (main)"]
    CI["GitHub Actions CI\napi-and-ai-gates · web-gates\nintelligence-gates · docker-build-verify"]

    GH -->|Push / PR| CI
    GH -->|Auto-Deploy| Vercel["Vercel Hobby\nNext.js 15 (apps/web)\nNEXT_PUBLIC_API_URL -> Render"]
    GH -->|Auto-Deploy| Render["Render Free Web Service (Singapore)\nDockerfile.render (non-root appuser, uid 1001)"]

    subgraph Container["Render Container (512 MB RAM Cap)"]
        SH["infra/start-render.sh"]
        UV["Uvicorn FastAPI\n127.0.0.1:8000 (--workers 1)"]
        NODE["Node.js 22 Express API\n0.0.0.0:$PORT (NODE_OPTIONS=--max-old-space-size=256)"]
        SH --> UV
        SH --> NODE
    end

    Render --- Container
    NODE -->|TLS pg.Pool max=8| Neon[("Neon Free PostgreSQL 16\nREQUIRE_POSTGRES=true")]
    NODE -->|Private redis://| Valkey[("Render Free Valkey 8\n25 MB, Singapore\nREQUIRE_REDIS=true")]
```

---

## 2. Consolidated Render Container (`Dockerfile.render` & `infra/start-render.sh`) **[Implemented]**

- **Multi-stage Build**: Stage 1 (`api-builder`) compiles TypeScript (`apps/api/dist`); Stage 2 (`runner`, `node:22-slim`) installs Python 3 + `/opt/venv` for FastAPI, copies production `node_modules` (`--omit=dev`), `database/`, and `ai/`, normalizes CRLF -> LF on `start-render.sh`, and drops privileges to non-root `appuser` (UID 1001).
- **Process Supervision**: `infra/start-render.sh` launches FastAPI on internal loopback `127.0.0.1:8000` (not publicly exposed), waits up to 15 seconds for its `/health` probe, starts Express on `0.0.0.0:${PORT}` (Render assigns `$PORT`, default `10000`), traps `SIGTERM`/`SIGINT` for graceful shutdown of both children, and exits if either process dies (`wait -n`).
- **Health Check**: `render.yaml` configures `healthCheckPath: /health` and `Dockerfile.render` includes `HEALTHCHECK` against `http://127.0.0.1:${PORT}/health`.

---

## 3. Local Development & Full-Stack Docker Compose **[Implemented]**

**Source**: `docker-compose.yml`

Local evaluation runs 5 isolated containers on an internal bridge network (`clientsphere-internal`) with persistent named volumes (`pgdata`, `redisdata`):

| Container | Image / Build | Port Mapping | Memory Limit |
|---|---|---|---|
| `clientsphere-postgres` | `postgres:16-alpine` | Internal `5432` | — |
| `clientsphere-redis` | `redis:7-alpine` (`--appendonly yes`) | Internal `6379` | — |
| `clientsphere-intelligence` | `services/intelligence/Dockerfile` | `${INTELLIGENCE_HOST_PORT:-8000}:8000` | `512M` |
| `clientsphere-api` | `apps/api/Dockerfile` | `${API_HOST_PORT:-4000}:4000` | `512M` |
| `clientsphere-web` | `apps/web/Dockerfile` | `${WEB_HOST_PORT:-3000}:3000` | `512M` |

---

## 4. Environment Configuration Matrix

| Variable | Service | Production Value / Source | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | Vercel (`apps/web`) | `https://<render-service>.onrender.com/api/v1` | Public browser API base URL |
| `NODE_ENV` | Render (`apps/api`) | `production` | Enables production guards & rate limiter |
| `REQUIRE_POSTGRES` | Render (`apps/api`) | `true` | Refuses PGlite fallback if Neon is unreachable |
| `REQUIRE_REDIS` | Render (`apps/api`) | `true` | Requires Valkey connectivity on startup & `/ready` |
| `DATABASE_URL` | Render (Secret) | Neon pooled URI (`?sslmode=require`) | Authoritative PostgreSQL 16 connection |
| `REDIS_URL` | Render (Secret) | Render internal `redis://...` (or external `rediss://...`) | Valkey / Redis connection |
| `PG_POOL_MAX` / `PG_CONNECT_TIMEOUT_MS` | Render (`apps/api`) | `8` / `15000` | Bounded Neon pool & cold-start tolerance |
| `CORS_ORIGIN` | Render (Secret/Config) | Exact `https://<project>.vercel.app` URL(s) | Strict CORS origin allowlist |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Render (`generateValue: true`) | 32+ char random secrets | HS256 JWT & session signing |
| `WEBHOOK_SIGNING_SECRET` / `LEAD_CAPTURE_TOKEN` | Render (`generateValue: true`) | Random secrets | Inbound webhook HMAC & lead capture auth |
| `AI_ENABLED` / `AI_PROVIDER` / `AI_PROMPT_VERSION` | Render (`apps/api`) | `true` / `mock` / `v1.0.0` | Zero-cost deterministic AI mode |
| `EMAIL_ADAPTER` / `CALENDAR_ADAPTER` / `TELEPHONY_ADAPTER` | Render (`apps/api`) | `sandbox` | Deterministic integration adapters |

---

## 5. CI/CD Pipeline (`.github/workflows/ci.yml`) **[Implemented]**

Triggered on pushes to `main`/`develop` and pull requests to `main`:

1. **`api-and-ai-gates`**: Node 22 -> `npm --prefix apps/api run typecheck` -> `npm --prefix apps/api test` (36 Vitest API/DB/security/Valkey tests) -> `npm --prefix apps/api run eval:ai` (7/7 golden AI security & groundedness gate).
2. **`web-gates`**: Node 22 -> `npm --prefix apps/web run typecheck` -> `npm --prefix apps/web test` (10 Vitest UI tests) -> `npm --prefix apps/web run build` (Next.js production build).
3. **`intelligence-gates`**: Python 3.13 -> `pip install -r services/intelligence/requirements.txt` -> `pytest -v` (5 FastAPI tests).
4. **`docker-build-verify`**: Runs after all 3 test jobs succeed -> `docker compose build`.

---

## 6. Deployment Limitations & Future Enhancements

- **No Staging Environment** **[Planned]**: Currently deploys directly from `main` to Vercel and Render.
- **No Automated Playwright CI Job** **[Planned]**: Playwright Chromium E2E (`apps/web/e2e/clientsphere.spec.ts`) is executed locally against Docker Compose rather than inside GitHub Actions.
- **Reverse Proxy Reference** **[Implemented as Reference]**: `infra/nginx.conf` provides a production reverse-proxy reference for self-hosted VM deployments; Vercel and Render handle TLS termination automatically in the managed cloud topology.
