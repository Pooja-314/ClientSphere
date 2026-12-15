# ClientSphere — Architectural Decision Records (ADRs)

This directory records the major architectural decisions made in **ClientSphere**. Where an initial implementation choice was made autonomously during early build phases without a separate historical RFC, it is explicitly labeled as a **Retrospective Architectural Rationale**.

| ADR | Title | Status | Provenance |
|---|---|---|---|
| [ADR-001](./ADR-001-modular-monolith-and-companion-intelligence-service.md) | Modular Monolith Express API with Companion FastAPI Intelligence Service | Accepted | Retrospective Architectural Rationale |
| [ADR-002](./ADR-002-shared-schema-multi-tenancy-with-jwt-tenant-context.md) | Shared-Schema Multi-Tenancy with Server-Derived JWT Tenant Context | Accepted | Retrospective Architectural Rationale |
| [ADR-003](./ADR-003-consolidated-render-container-for-zero-cost-deployment.md) | Consolidated Express + FastAPI Render Container for Zero-Cost Cloud Deployment | Accepted | Recorded Deployment Decision |
| [ADR-004](./ADR-004-deterministic-mock-ai-provider-and-jsonb-rag-embeddings.md) | Deterministic Mock AI Provider Default & JSONB RAG Embeddings | Accepted | Retrospective Architectural Rationale |
| [ADR-005](./ADR-005-postgresql-authoritative-automation-recovery-with-render-valkey.md) | PostgreSQL-Authoritative Automation Recovery with Ephemeral Render Valkey | Accepted | Recorded Infrastructure Decision |
| [ADR-006](./ADR-006-many-to-many-contact-company-roles-separate-from-job-title.md) | Many-to-Many Contact-Company Roles Separate from Contact Job Title | Accepted | Recorded Production QA Decision |
