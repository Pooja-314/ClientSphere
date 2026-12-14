# ClientSphere — Enterprise CRM, Sales Pipeline & Workflow Automation Platform

ClientSphere is a multi-tenant enterprise CRM platform featuring lead/contact/company/opportunity management, many-to-many contact-company relationships, multi-representative opportunity collaboration, a persisted drag-and-drop Kanban sales pipeline, CSV import & deduplication, a loop-safe workflow automation engine, a Python FastAPI Sales Intelligence service, and grounded AI/agentic workflows with human-in-the-loop approvals.

## Architecture Overview

| Layer | Technology | Port | Responsibility |
| --- | --- | --- | --- |
| Frontend (`apps/web`) | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, TanStack Query, Recharts | `3000` | 30 enterprise SaaS screens, Kanban board, dashboards, AI assistant UI |
| Core Backend (`apps/api`) | Node.js 22, Express, TypeScript, Zod, JWT + Refresh Rotation, BullMQ | `4000` | Authoritative business API, RBAC, tenant isolation, automation engine, AI/RAG/Agent orchestration |
| Intelligence Service (`services/intelligence`) | Python 3.13, FastAPI, Pydantic v2, pytest | `8000` | CSV lead normalization, deduplication, explainable scoring, sales velocity & baseline forecasting, AI chunking/embedding pipeline |
| Database (`database/migrations`) | PostgreSQL 16 (with PGlite zero-dependency local fallback) | `5432` | Multi-tenant relational schema, constraints, audit history, RAG vectors & agent checkpoints |
| Cache & Queue | Redis 7 / BullMQ | `6379` | Async automation jobs, delayed follow-ups, rate limiting |

## Quick Start (Local Development)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm --prefix apps/api install
   npm --prefix apps/web install
   pip install -r services/intelligence/requirements.txt
   ```
3. Run services (Express automatically runs PostgreSQL migrations and seeds synthetic multi-tenant data on startup; if PostgreSQL is not running locally, it transparently falls back to embedded PostgreSQL via PGlite):
   ```bash
   # Terminal 1 - Express API (http://localhost:4000, Swagger at http://localhost:4000/api/docs)
   npm run dev:api

   # Terminal 2 - Next.js Frontend (http://localhost:3000)
   npm run dev:web

   # Terminal 3 - FastAPI Intelligence Service (http://localhost:8000/docs)
   uvicorn app.main:app --app-dir services/intelligence --port 8000 --reload
   ```

## Docker Compose Full Stack

```bash
docker compose up -d --build
# Optional: override host ports if 3000/4000 are already in use on your machine:
# API_HOST_PORT=4006 WEB_HOST_PORT=3006 NEXT_PUBLIC_API_URL=http://localhost:4006/api/v1 docker compose up -d --build
```

## Seeded Demo Credentials (Synthetic Data Only)

Password for all seeded users: `Password123!`

| Role | Email | Tenant |
| --- | --- | --- |
| CRM Administrator | `admin@acme.clientsphere.demo` | Acme Enterprise Solutions |
| Sales Manager | `manager@acme.clientsphere.demo` | Acme Enterprise Solutions |
| Sales Rep 1 (NA Team) | `rep1@acme.clientsphere.demo` | Acme Enterprise Solutions |
| Sales Rep 2 (EMEA Team) | `rep2@acme.clientsphere.demo` | Acme Enterprise Solutions |
| Marketing User | `marketing@acme.clientsphere.demo` | Acme Enterprise Solutions |
| Support User | `support@acme.clientsphere.demo` | Acme Enterprise Solutions |
| Tenant 2 Admin (Isolation Test) | `admin@globex.clientsphere.demo` | Globex Industries |

## Verification & Testing Commands

```bash
npm run test:api                         # 25 Express API, DB, RBAC, tenant isolation, capstone & AI tests
npm run eval:ai                          # 7-case Deterministic AI Golden Evaluation Harness
npm run test:web                         # 4 Frontend Vitest + React Testing Library tests
pytest services/intelligence/tests -v    # 5 FastAPI Lead Processing, Sales Intelligence & AI Pipeline tests
npx --prefix apps/web playwright test    # 8 Chromium Browser E2E journeys against live Docker stack
node scripts/verify-live-stack.mjs       # 11 Live Docker Compose stack API/DB/AI checks
```

## Documentation Index

See `docs/` for architecture, database design, security, API documentation, FastAPI intelligence, workflow engine, AI architecture/security/evaluation, integrations, deployment, testing strategy, incident response, troubleshooting, design decisions, known limitations, [docs/assessment-coverage.md](docs/assessment-coverage.md), [docs/verification-report.md](docs/verification-report.md), [docs/demo-script.md](docs/demo-script.md), and [docs/release-readiness-report.md](docs/release-readiness-report.md).
