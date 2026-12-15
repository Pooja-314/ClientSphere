# ADR-001: Modular Monolith Express API with Companion FastAPI Intelligence Service

- **Status**: Accepted
- **Provenance**: Retrospective Architectural Rationale

## Context

ClientSphere requires both strongly consistent transactional CRM operations (lead conversion across 5+ tables, pipeline stage transitions, RBAC, audit logging) and Python-native analytical / CSV processing capabilities (lead normalization, duplicate scoring, sales velocity, and forecasting formulas).

## Problem

Splitting every CRM domain (Leads, Contacts, Companies, Opportunities, Activities, Audit) into independent microservices would require distributed transactions (sagas/outbox) for simple workflows like lead conversion, increase latency, and complicate zero-cost deployment. Conversely, writing all numerical/CSV processing solely in Node.js would omit the required standalone Python FastAPI intelligence service.

## Decision

Implement the core business platform (`apps/api`) as a **modular monolith** in TypeScript/Express organized into 12 vertical domain modules sharing a single PostgreSQL 16 database, alongside a **companion Python FastAPI service** (`services/intelligence`) exposing Pydantic-validated endpoints for CSV processing, sales intelligence, and knowledge chunking.

## Alternatives Considered

1. **Full Microservices Architecture (10+ services)**: Rejected due to distributed transaction complexity, operational overhead, and inability to fit within ₹0/month cloud hosting limits.
2. **Pure Node.js Monolith (No Python Service)**: Rejected because Python FastAPI lead processing and sales intelligence are explicit architectural requirements.
3. **Pure Python FastAPI Backend**: Rejected to maintain full-stack TypeScript contract sharing and Express/Next.js ecosystem alignment.

## Reasons for Selection

- Preserves single-database ACID transactions (`db.transaction`) across Leads, Contacts, Companies, Opportunities, and Audit Logs.
- Enables independent Python unit testing (`pytest`) and benchmarking (`services/intelligence/data/benchmark.py`) for analytical formulas.

## Advantages

- Strong relational consistency with zero distributed-transaction overhead.
- Clean vertical module boundaries (`apps/api/src/modules/*`) that can be extracted later if needed.
- Independent FastAPI contract validation via Pydantic v2.

## Disadvantages

- Express currently executes CSV import, analytics SQL, and RAG ingestion in-process rather than proxying every request to FastAPI over HTTP, creating partial algorithmic overlap between `apps/api/src/utils/normalize.ts` and `services/intelligence/app/services/lead_processor.py`.

## Consequences

- Future iterations can wire `apps/api` to delegate heavy CSV batch jobs and ML scoring to `INTELLIGENCE_SERVICE_URL` without changing frontend API contracts.
