# ClientSphere System Architecture

## Service Boundaries & Data Ownership
- **Next.js 15 Frontend (`apps/web`)**: Presentation layer, routing for 30 enterprise screens, TanStack Query caching, Recharts visualizations, Kanban drag-and-drop UI. Never trusted for authorization or tenant scoping.
- **Express Business API (`apps/api`)**: Authoritative owner of all transactional CRM state, authentication/session lifecycle, RBAC, tenant isolation, workflow automation execution, webhook verification, and AI/Agent orchestration.
- **FastAPI Intelligence Service (`services/intelligence`)**: Stateless analytical and data-processing microservice responsible for CSV lead validation/normalization/deduplication/scoring, sales velocity & baseline forecasting formulas, and RAG text chunking/embedding pipelines.
- **PostgreSQL 16**: Authoritative multi-tenant relational system of record. Local development supports embedded PGlite PostgreSQL 16 automatically when an external PostgreSQL server is unavailable.
- **Redis 7 / BullMQ**: Asynchronous job queue for delayed automation actions and retries (with deterministic in-memory fallback for local tests).

See `diagrams/system-architecture.md` and `diagrams/service-data-flow.md`.
