# ClientSphere — Architecture Documentation Index

This directory contains the engineering architecture documentation for **ClientSphere**, an enterprise multi-tenant CRM, Sales Pipeline, Workflow Automation, and AI Sales Intelligence platform.

Every document in this directory reflects the **actual current implementation** on `main` (verified directly against source files, SQL migrations, infrastructure manifests, and automated test suites) rather than an idealized or aspirational design.

---

## Implementation Status Legend

Throughout these documents, capabilities are explicitly tagged with one of three statuses:

| Badge | Meaning |
|---|---|
| **[Implemented]** | Built, integrated, and verified in the current repository and/or test suites. |
| **[Partially Implemented]** | Core building blocks or standalone service boundaries exist, but end-to-end wiring, live external credentials, or distributed execution is not active in production. |
| **[Planned]** | Recommended architectural evolution not yet implemented in the repository. |

---

## Documentation Index

| Document | Scope & Audience | Key Diagrams |
|---|---|---|
| [HLD.md](./HLD.md) | **High-Level Design** — System context, container architecture, service responsibilities, data flows, multi-tenancy, deployment topology, constraints, and trade-offs. | C4 System Context, C4 Container, Deployment Topology, Major Data Flow |
| [LLD.md](./LLD.md) | **Low-Level Design** — Frontend & backend module organization, middleware pipeline, auth/RBAC/tenant scoping, CRM workflows, Kanban, analytics, AI, Redis recovery, transactions, and optimistic locking. | Auth/Refresh, Lead Conversion, Kanban Stage Transition, Role-Scoped Dashboard, Agent Approval Sequence Diagrams |
| [DATABASE_DESIGN.md](./DATABASE_DESIGN.md) | **Database Design** — Authoritative 50-table PostgreSQL 16 schema derived directly from `database/migrations/001–003`, ER diagrams, many-to-many models, indexes, constraints, audit logging, and transactions. | Core CRM ER, Imports/Automation/Integrations ER, AI/RAG/Agent ER |
| [API_DESIGN.md](./API_DESIGN.md) | **API Design** — Complete Express REST `/api/v1` and FastAPI endpoint inventory, authentication, RBAC permission requirements, request/response contracts, validation, pagination, and error format. | Request Lifecycle & Middleware Pipeline |
| [SECURITY_ARCHITECTURE.md](./SECURITY_ARCHITECTURE.md) | **Security Architecture** — JWT lifecycle, refresh-token reuse detection, bcrypt password hashing, 5-role RBAC + resource visibility, tenant isolation, CORS, webhook HMAC verification, AI prompt-injection defenses, and implemented vs. recommended controls. | Defense-in-Depth & Tenant Isolation Flow |
| [AI_ARCHITECTURE.md](./AI_ARCHITECTURE.md) | **AI Architecture** — Provider abstraction (`AI_PROVIDER=mock` in production vs. optional `openai_compatible`), grounded Sales Assistant, tenant/role-scoped RAG, stateful Follow-Up Agent with human-in-the-loop approvals, and 7-case golden evaluation gate. | Grounded Q&A & RAG Pipeline, Agent State Machine |
| [DEPLOYMENT_ARCHITECTURE.md](./DEPLOYMENT_ARCHITECTURE.md) | **Deployment Architecture** — Actual zero-cost production topology (Vercel Hobby + Render Free Singapore + Neon Free PostgreSQL 16 + Render Free Key Value/Valkey 8), Docker Compose local stack, GitHub Actions CI/CD, and environment variables. | Production Cloud Topology & Container Startup Flow |
| [SCALABILITY_AND_RELIABILITY.md](./SCALABILITY_AND_RELIABILITY.md) | **Scalability & Reliability** — Connection pooling, health/readiness probes, Valkey reconnection and PostgreSQL-backed automation recovery, free-tier resource ceilings, backup/restore procedures, and future scaling roadmap. | Recovery & Graceful Degradation Flow |
| [adr/README.md](./adr/README.md) | **Architectural Decision Records (ADRs)** — Individual ADRs documenting the context, alternatives, and trade-offs behind major architectural choices. | — |

---

## Core Codebase Map

| Layer | Repository Path | Runtime / Stack |
|---|---|---|
| Frontend Web App | `apps/web/src/` | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, TanStack Query v5, Recharts |
| Core Business API | `apps/api/src/` | Node.js 22, Express 4, TypeScript, `pg` / `@electric-sql/pglite`, `ioredis`, Zod |
| Python Intelligence Service | `services/intelligence/app/` | Python 3.13, FastAPI, Pydantic v2, Uvicorn |
| Authoritative SQL Migrations | `database/migrations/` | PostgreSQL 16 (`001_core_crm.sql`, `002_imports_automation_integrations.sql`, `003_ai_rag_agents.sql`) |
| Versioned AI Governance Assets | `ai/` | Prompt templates, tool schemas, agent graph definition, golden evaluation dataset |
| Infrastructure & CI/CD | `Dockerfile.render`, `render.yaml`, `docker-compose.yml`, `infra/`, `.github/workflows/ci.yml` | Docker, Render Blueprint, Vercel config, GitHub Actions |
