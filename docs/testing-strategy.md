# Testing Strategy

## Test Suites
1. **Express Backend, DB, Security & AI Suite (`apps/api/src/__tests__/clientsphere.test.ts`)**:
   - Executes against real PostgreSQL SQL (PGlite) with full migrations and synthetic multi-tenant seed data.
   - Covers: health/readiness, JWT auth, refresh token rotation & reuse detection, RBAC (`support_user` denied leads), strict multi-tenant isolation (Acme vs Globex), many-to-many contact-company relationships, multi-rep opportunity collaboration & team visibility, transactional lead conversion + duplicate conversion rejection, Kanban stage persistence, CSV import idempotency & duplicate/error handling, automation max-depth loop prevention, HMAC webhook verification + idempotency, prompt injection blocking, RAG tenant/role isolation, stateful agent human-approval & idempotent replay, and deterministic AI golden evaluation.
2. **Python FastAPI Suite (`services/intelligence/tests/test_intelligence.py`)**:
   - Covers: health/readiness, CSV normalization/deduplication/explainable scoring/idempotency, empty/invalid CSV failure path, sales velocity & baseline forecast exact formulas, and AI knowledge chunking/embedding pipeline idempotency.
3. **Frontend Component Suite (`apps/web/src/__tests__/ui.test.tsx`)**:
   - Covers: currency formatting, KPI cards, status badges, and empty states via Vitest + React Testing Library.
