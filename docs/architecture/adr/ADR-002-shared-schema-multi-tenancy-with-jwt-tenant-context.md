# ADR-002: Shared-Schema Multi-Tenancy with Server-Derived JWT Tenant Context

- **Status**: Accepted
- **Provenance**: Retrospective Architectural Rationale

## Context

ClientSphere serves multiple isolated customer organizations (e.g., Acme Enterprise and Globex Corp) and must guarantee that no user in one organization can read, modify, or infer records belonging to another organization.

## Problem

How should tenant data be partitioned in PostgreSQL and how should tenant identity be established on every API request while staying compatible with Neon Free connection limits and PGlite tests?

## Decision

Adopt **shared-database, shared-schema multi-tenancy** where every tenant-owned table includes `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE` and composite indexes prefixed with `organization_id`. Derive `req.user.organizationId` exclusively from the verified HS256 JWT (`apps/api/src/middleware/auth.ts`), re-validated against `users(id, organization_id)` on every request, and require every query to bind `organization_id = $1`.

## Alternatives Considered

1. **Database-per-Tenant**: Rejected because Neon Free limits database/compute provisioning and migrations across N databases increase operational complexity.
2. **Schema-per-Tenant**: Rejected because dynamic `search_path` switching complicates connection pooling (`pg.Pool`) and PGlite compatibility.
3. **Client-Supplied `X-Organization-Id` Header**: Rejected as insecure unless strictly validated against server-side identity.

## Reasons for Selection

- Works identically across Neon PostgreSQL 16, Docker PostgreSQL 16, and embedded PGlite.
- Keeps connection pooling efficient (`PG_POOL_MAX=8`) with a single migration lifecycle.
- Eliminates IDOR/tenant-spoofing by deriving `organizationId` from signed server-side identity.

## Advantages

- Low infrastructure cost and simple schema migrations.
- Fast tenant-prefixed index scans.
- Cross-tenant requests consistently return `404 NOT_FOUND` without disclosing record existence.

## Disadvantages

- Relies on developer discipline and automated security tests to ensure every query includes `organization_id = $1` (PostgreSQL Row-Level Security is not yet enabled as a second layer).

## Consequences

- Cross-tenant isolation tests (`clientsphere.test.ts`, `security_and_edge_cases.test.ts`, `crm_enhancements.test.ts`) are mandatory CI gates.
- Adding PostgreSQL RLS (`SET LOCAL app.current_org_id`) remains a straightforward future hardening step.
