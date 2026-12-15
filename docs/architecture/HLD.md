# ClientSphere — High-Level Design (HLD)

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

---

## 1. Executive Architectural Overview

**ClientSphere** is a multi-tenant enterprise Customer Relationship Management (CRM), Sales Pipeline, Workflow Automation, and AI Sales Intelligence platform. The system is built as a modular monorepo comprising:

1. **Next.js 15 Frontend (`apps/web`)** **[Implemented]**: Server/client hybrid App Router UI with 30 static routes and 9 dynamic detail routes, TanStack Query state synchronization, light/dark themes, interactive Kanban drag-and-drop, and role-scoped dashboards.
2. **Express 4 Business API (`apps/api`)** **[Implemented]**: Authoritative REST API (`/api/v1/*`) enforcing JWT authentication, 5-role RBAC, resource-level ownership/team visibility, strict `organization_id` tenant isolation, transactional CRM workflows, audit logging, workflow automation execution, and grounded AI/RAG/agent orchestration.
3. **FastAPI Intelligence Service (`services/intelligence`)** **[Partially Implemented]**: Independently testable Python 3.13 FastAPI microservice implementing CSV lead normalization/scoring, deterministic sales intelligence calculations, and knowledge text chunking. It is co-deployed on `127.0.0.1:8000` in the consolidated Render container (`infra/start-render.sh`) and as a dedicated service in `docker-compose.yml`; however, Express currently executes CSV import, analytics, and RAG ingestion in-process in TypeScript rather than proxying live HTTP calls to `INTELLIGENCE_SERVICE_URL`.
4. **PostgreSQL 16 (`database/migrations/`)** **[Implemented]**: Authoritative relational system of record (50 tables across 3 migrations) hosted on **Neon Free** in production, with an embedded `@electric-sql/pglite` engine available strictly for local development and automated Vitest runs (`REQUIRE_POSTGRES=true` disables fallback in production).
5. **Redis / Valkey 8 (`apps/api/src/config/redis.ts`)** **[Partially Implemented]**: Connected via `ioredis` to **Render Free Key Value (Valkey 8, 25 MB, Singapore)** in production (`REQUIRE_REDIS=true`) for readiness probing and connection infrastructure. Authoritative workflow execution state and recovery remain in PostgreSQL (`automation_executions`), and BullMQ `Queue`/`Worker` instances are not currently instantiated.

---

## 2. Business Requirements & System Objectives

- **Multi-Tenant Enterprise Isolation** **[Implemented]**: Support multiple independent organizations (e.g., Acme Enterprise, Globex Corp) in a shared schema with strict server-derived `organization_id` scoping on every read and write.
- **Full Revenue Lifecycle Management** **[Implemented]**: Manage Leads (with explainable scoring and transactional conversion), Contacts (with many-to-many Company relationships), Companies, Opportunities (with multi-rep collaboration, stage history, and inline editing), interactive Pipeline Kanban, and typed Activities (Tasks, Calls, Emails, Meetings, Follow-ups).
- **Role-Based Operational Views** **[Implemented]**: Enforce five distinct roles (`crm_admin`, `sales_manager`, `sales_rep`, `marketing_user`, `support_user`) with server-side data scoping on CRM entities, dashboards, and forecasts.
- **Controlled Automation & Integrations** **[Implemented — Sandbox Adapters]**: Event-driven workflow rules with loop prevention, cooldowns, retries, and PostgreSQL recovery, plus HMAC-verified inbound webhooks and sandbox adapters for Email, Calendar, and Telephony.
- **Governed AI & Agentic Workflows** **[Implemented — Deterministic Mock Provider in Production]**: Grounded CRM Q&A, tenant/role-scoped RAG knowledge search, stateful Follow-Up Agent with mandatory human approval for write tools, prompt-injection defenses, and a CI-gated golden evaluation suite.
- **Zero-Cost Public Cloud Operability** **[Implemented]**: Deployable at ₹0/month using Vercel Hobby, Render Free (512 MB RAM), Neon Free PostgreSQL 16, and Render Free Key Value (25 MB Valkey 8).

---

## 3. Functional & Non-Functional Requirements

### Functional Requirements

| Domain | Core Capabilities | Status |
|---|---|---|
| Core CRM | Leads, Contacts, Companies, Many-to-Many Contact-Company roles, Opportunities, Opportunity Team Members | **[Implemented]** |
| Pipeline & Forecasting | Multi-pipeline Kanban drag-and-drop, controlled stage transitions, stage history, baseline forecast categories | **[Implemented]** |
| Activities | Unified Activities + typed detail views (`/tasks/[id]`, `/calls/[id]`, `/emails/[id]`, `/calendar/[id]`, `/activities/[id]`) | **[Implemented]** |
| Role-Scoped Dashboards | Distinct server-scoped dashboards for Admin (`organization`), Manager (`team`), Rep (`personal`), Marketing (`marketing`), Support (`403` + ops workspace) | **[Implemented]** |
| Imports & Deduplication | CSV preview, validation, normalization, idempotent execution, duplicate candidate detection & merge/dismiss | **[Implemented]** |
| Workflow Automation | 8 triggers, 8 condition operators, 8 actions, loop/depth guards, PostgreSQL startup recovery | **[Implemented]** |
| AI & Agents | Grounded Sales Assistant, RAG search, Follow-Up Agent with checkpoints & human approval (`AI_PROVIDER=mock` in prod) | **[Implemented]** |
| External Integrations | Inbound lead capture, HMAC-signed webhooks, sandbox Email/Calendar/Telephony adapters | **[Implemented — Sandbox]** |

### Non-Functional Requirements

| Attribute | Current Implementation | Status |
|---|---|---|
| **Security** | bcrypt password hashing, HS256 JWT access tokens, rotating SHA-256 hashed refresh tokens with reuse-family revocation, Helmet headers, strict CORS allowlist, 300 req/min rate limit, Zod validation, immutable `audit_logs` | **[Implemented]** |
| **Data Consistency** | ACID PostgreSQL transactions (`db.transaction`) for lead conversion, activity metadata updates, duplicate merges, and RAG ingestion; optimistic concurrency (`version`) on Opportunities and Leads | **[Implemented]** |
| **Observability** | Structured JSON logs (`apps/api/src/config/logger.ts`), `X-Correlation-Id` propagation across Express and FastAPI, `/health` and `/ready` probes, OpenAPI/Swagger UI at `/api/docs` | **[Implemented]** |
| **Memory Efficiency** | Consolidated Render container (`Dockerfile.render`) caps Node heap (`--max-old-space-size=256`) and Uvicorn (`--workers 1`) to stay within Render Free 512 MB RAM | **[Implemented]** |
| **Availability** | Render Free spins down after 15 minutes of inactivity (cold start ~30–60s); Render Valkey Free has no persistence (`25 MB`) — PostgreSQL remains authoritative | **[Implemented — Free-Tier Constraint]** |

---

## 4. Architecture Style & Rationale

ClientSphere uses a **Modular Monolith API + Companion Intelligence Microservice** architecture with a **Decoupled SPA/SSR Frontend**:

- **Why Modular Monolith for `apps/api`**: Core CRM entities (Leads, Contacts, Companies, Opportunities, Activities, Audit Logs) require frequent multi-table ACID transactions (e.g., converting a Lead into a Contact + Company + ContactCompany + Opportunity + LeadHistory + AuditLog). Keeping these modules in one Express service backed by a single PostgreSQL database guarantees strong consistency and eliminates distributed transaction overhead.
- **Why Separate FastAPI Service (`services/intelligence`)**: Python is well suited for tabular CSV processing, numerical forecasting/analytics formulas, and text/NLP chunking pipelines. Isolating it behind FastAPI + Pydantic contracts enables independent Python testing (`pytest`) and future ML scaling, while consolidating it into `Dockerfile.render` keeps cloud hosting within ₹0/month.
- **Why Shared-Database, Shared-Schema Multi-Tenancy**: Every tenant-owned table carries `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE` and composite indexes prefixed with `organization_id`. This keeps Neon Free connection counts low (`PG_POOL_MAX=8`) while allowing strict server-side tenant filtering from the authenticated JWT.

---

## 5. System Context (C4 Level 1)

```mermaid
flowchart TB
    Admin["CRM Administrator\n(Org-wide KPIs, Users, Roles, Settings, Audit)"]
    Manager["Sales Manager\n(Team Pipeline, Forecasting, Approvals)"]
    Rep["Sales Representative\n(Personal Workspace, Leads, Deals, AI)"]
    Marketing["Marketing User\n(Lead Acquisition, Imports, Automations)"]
    Support["Support User\n(Customer Contacts, Companies, Activities)"]
    WebhookSrc["External Systems\n(Inbound Lead Capture & Signed Webhooks)"]
    OptionalLLM["Optional OpenAI-Compatible LLM\n(Disabled in Prod: AI_PROVIDER=mock)"]

    CS["ClientSphere Platform\nEnterprise CRM, Pipeline, Automation & AI"]

    Admin -->|HTTPS / Browser| CS
    Manager -->|HTTPS / Browser| CS
    Rep -->|HTTPS / Browser| CS
    Marketing -->|HTTPS / Browser| CS
    Support -->|HTTPS / Browser| CS
    WebhookSrc -->|HTTPS + HMAC-SHA256 / Token| CS
    CS -.->|Optional HTTPS when AI_PROVIDER=openai_compatible| OptionalLLM
```

---

## 6. Container Architecture (C4 Level 2)

```mermaid
flowchart LR
    Browser["User Browser\n(React / Next.js Client)"]

    subgraph Vercel["Vercel Hobby (Edge / Serverless)"]
        Web["Next.js 15 App Router\napps/web\n30 Static + 9 Dynamic Routes\nTanStack Query + Tailwind"]
    end

    subgraph Render["Render Free Web Service (Singapore, 512 MB RAM)"]
        Entry["infra/start-render.sh\nProcess Supervisor"]
        API["Express 4 REST API\napps/api (:10000)\nAuth, RBAC, CRM, RAG, Agent, Automation"]
        FastAPI["FastAPI Intelligence Service\nservices/intelligence (127.0.0.1:8000)\nCSV, Analytics, Chunking Contracts"]
        Entry --> API
        Entry --> FastAPI
    end

    subgraph DataTier["Managed Data & Cache Tier (Zero-Cost)"]
        Neon[("Neon Free\nPostgreSQL 16 (TLS)\n50 Tables — Authoritative Store")]
        Valkey[("Render Key Value\nValkey 8 (25 MB, Singapore)\nInternal redis:// Health & Cache")]
    end

    Browser -->|HTTPS| Web
    Browser -->|HTTPS + Bearer JWT\n/api/v1/*| API
    API -->|pg Pool + SSL\nPG_POOL_MAX=8| Neon
    API -->|ioredis\nredis:// internal| Valkey
    API -.->|Configured INTELLIGENCE_SERVICE_URL\nCurrently in-process in Express| FastAPI
```

---

## 7. Major Services & Responsibilities

| Service | Primary Responsibilities | Key Source Entrypoints |
|---|---|---|
| **Web Frontend (`apps/web`)** | App Router pages, JWT token lifecycle & auto-refresh (`lib/api.ts`), role-aware navigation & dashboards, Kanban drag-and-drop, Opportunity & Activity inline editing, AI Assistant & Approval UI. | `apps/web/src/app/layout.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/providers.tsx` |
| **Express API (`apps/api`)** | Authentication & refresh rotation, RBAC & visibility filtering, all CRM CRUD & transactions, CSV imports & deduplication, workflow automation engine + startup recovery, grounded AI Q&A, RAG, stateful Follow-Up Agent, audit logging, Swagger UI. | `apps/api/src/server.ts`, `apps/api/src/app.ts`, `apps/api/src/modules/*` |
| **Intelligence Service (`services/intelligence`)** | Standalone FastAPI endpoints for CSV lead normalization/scoring (`/api/v1/leads/process-csv`), deterministic sales analytics & forecasting (`/api/v1/intelligence/analyze`), and knowledge chunking/embedding (`/api/v1/ai/pipeline/ingest`). | `services/intelligence/app/main.py`, `services/intelligence/app/services/*` |
| **PostgreSQL 16 (`database/`)** | Authoritative persistence for all CRM entities, refresh tokens, idempotency keys, automation executions, agent checkpoints, human approvals, knowledge chunks, and audit logs. | `database/migrations/001–003.sql`, `apps/api/src/db/client.ts` |
| **Redis / Valkey 8** | Low-latency readiness-checked key-value infrastructure (`apps/api/src/config/redis.ts`) supporting plaintext internal `redis://` (Render) and TLS `rediss://` (Upstash/external). | `apps/api/src/config/redis.ts` |

---

## 8. Inter-Service Communication

| Caller | Callee | Protocol & Auth | Current Runtime Behavior |
|---|---|---|---|
| Browser (`apps/web`) | Express API (`apps/api`) | HTTPS JSON + `Authorization: Bearer <JWT>` + `X-Correlation-Id` | **[Implemented]** Direct browser-to-API calls via `NEXT_PUBLIC_API_URL`, with automatic `401` refresh-token rotation in `apps/web/src/lib/api.ts`. |
| Express API (`apps/api`) | PostgreSQL (Neon / Docker) | TCP/TLS (`pg.Pool`) | **[Implemented]** Parameterized SQL queries (`$1..$N`) and explicit `BEGIN/COMMIT/ROLLBACK` transactions. |
| Express API (`apps/api`) | Valkey / Redis | TCP (`ioredis`, `redis://` or `rediss://`) | **[Implemented]** `PING` readiness checks and lifecycle logging; bounded exponential reconnect backoff (up to 5s). |
| Express API (`apps/api`) | FastAPI (`services/intelligence`) | HTTP `127.0.0.1:8000` (Render) / `intelligence:8000` (Docker) | **[Partially Implemented]** `INTELLIGENCE_SERVICE_URL` is configured in `env.ts` and FastAPI is co-started, but Express currently runs CSV parsing, analytics SQL, and RAG ingestion in-process. |
| Express API (`apps/api`) | OpenAI-Compatible LLM | HTTPS JSON + Bearer API Key | **[Partially Implemented]** Implemented in `apps/api/src/ai/provider.ts` with AbortController timeout; inactive in production where `AI_PROVIDER=mock`. |

---

## 9. Major Data Flow

```mermaid
flowchart LR
    U["Authenticated User"] -->|1. HTTP Request + JWT| MW["Express Middleware\nHelmet -> CORS -> JSON -> Correlation -> RateLimit"]
    MW -->|2. Verify JWT & Load Teams| Auth["requireAuth + requirePermission\napps/api/src/middleware/auth.ts"]
    Auth -->|3. Validate Payload| Zod["Zod Schema Validation"]
    Zod -->|4. Apply Tenant + Visibility Clause| Mod["Feature Route / Service\nleads, contacts, opps, activities, analytics, ai"]
    Mod -->|5. Parameterized SQL / Transaction| PG[("PostgreSQL 16\norganization_id scoped")]
    Mod -->|6. Side Effects| Auto["Automation Engine\n& Audit Log"]
    Auto --> PG
    Mod -->|7. JSON Response + X-Correlation-Id| U
```

---

## 10. Authentication, Authorization & Multi-Tenancy Overview

- **Authentication** **[Implemented]**: Email/password login (`bcryptjs`), short-lived HS256 JWT access tokens (`15m` default), and opaque 48-byte random refresh tokens stored as SHA-256 hashes in `refresh_tokens` with family-based reuse detection. See [SECURITY_ARCHITECTURE.md](./SECURITY_ARCHITECTURE.md).
- **Authorization** **[Implemented]**: Two-layer enforcement:
  1. **Role-Based Permissions (`ROLE_PERMISSIONS`)**: 5 roles (`crm_admin`, `sales_manager`, `sales_rep`, `marketing_user`, `support_user`) checked via `requirePermission(...)` and `requireRoles(...)`.
  2. **Resource-Level Visibility (`buildVisibilityClause` & analytics scope helpers)**: Restricts records by `owner_id`, `team_id = ANY(teamIds)`, and `opportunity_team_members`.
- **Multi-Tenancy** **[Implemented]**: Tenant context (`req.user.organizationId`) is derived exclusively from the verified JWT and validated against `users.is_active` on every request—never trusted from request bodies or query parameters.

---

## 11. Deployment Topology

```mermaid
flowchart TB
    subgraph Client["Public Internet"]
        Users["End Users & Reviewers"]
    end

    subgraph Edge["Vercel Hobby (₹0/mo)"]
        VercelApp["Next.js 15 Frontend\nHTTPS + Security Headers\nvercel.json"]
    end

    subgraph Singapore["Render Free — Singapore Region (₹0/mo)"]
        RenderWeb["Web Service: clientsphere-api\nDockerfile.render (512 MB RAM)\nExpress :10000 + FastAPI 127.0.0.1:8000"]
        RenderKV[("Render Free Key Value\nValkey 8 (25 MB RAM)\nInternal redis://")]
        RenderWeb <-->|Low-latency Private Network| RenderKV
    end

    subgraph CloudDB["Neon Free Tier (₹0/mo)"]
        NeonPG[("Neon Serverless PostgreSQL 16\nPooled Connection + sslmode=require")]
    end

    Users -->|HTTPS| VercelApp
    Users -->|HTTPS REST /api/v1| RenderWeb
    RenderWeb <-->|TLS pg.Pool max=8| NeonPG
```

---

## 12. External Dependencies, Constraints & Trade-Offs

| Constraint / Trade-Off | Rationale & Impact |
|---|---|
| **Express + FastAPI consolidated into one Render container** | Render Free provides 750 instance-hours/month across all web services; two separate services would exhaust the free quota in ~15 days. Consolidation fits within ~150–230 MB RSS (under the 512 MB cap) at the cost of shared container lifecycle. |
| **JSONB 32-dim deterministic embeddings instead of `pgvector`** | Keeps the exact same SQL migrations runnable on Neon PostgreSQL 16, Docker PostgreSQL 16, and embedded PGlite without requiring native C extensions. Trade-off: brute-force cosine similarity in Node.js is suitable for small/medium org knowledge bases, not millions of vectors. |
| **`AI_PROVIDER=mock` in production** | Guarantees ₹0/month operating cost, zero external API key exposure, and 100% deterministic grounded responses backed by real PostgreSQL records. Trade-off: responses are template-formatted grounded summaries rather than generative LLM prose unless an operator enables `openai_compatible`. |
| **In-process automation execution + PostgreSQL recovery (no active BullMQ workers)** | Avoids background polling overhead and volatile job loss on Render Free Valkey (25 MB, no persistence). Trade-off: delayed actions (`schedule_delayed_action`) are logged rather than dispatched by a distributed timer queue. |
| **Dual-engine database adapter (`pg` + PGlite)** | Enables zero-dependency local development and fast isolated Vitest runs while production locks strictly to PostgreSQL via `REQUIRE_POSTGRES=true`. |

---

## Related Documents

- [Low-Level Design (LLD)](./LLD.md)
- [Database Design](./DATABASE_DESIGN.md)
- [API Design](./API_DESIGN.md)
- [Security Architecture](./SECURITY_ARCHITECTURE.md)
- [AI Architecture](./AI_ARCHITECTURE.md)
- [Deployment Architecture](./DEPLOYMENT_ARCHITECTURE.md)
- [Scalability & Reliability](./SCALABILITY_AND_RELIABILITY.md)
- [Architectural Decision Records](./adr/README.md)
