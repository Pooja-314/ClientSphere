# ClientSphere — Security Architecture

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

---

## 1. Defense-in-Depth Overview

```mermaid
flowchart TB
    Client["Client Browser / External Caller"]
    L1["1. Transport & Edge Headers\nHTTPS (Vercel/Render) · Vercel security headers · Helmet"]
    L2["2. Perimeter Controls\nStrict CORS Allowlist · 5MB JSON cap · 300 req/min Rate Limit"]
    L3["3. Authentication\nJWT HS256 (requireAuth) · Active-User DB Check · Refresh Rotation"]
    L4["4. Authorization & Tenant Isolation\n5-Role RBAC · buildVisibilityClause · Server-Derived organization_id"]
    L5["5. Input & AI Guardrails\nZod Schemas · Parameterized SQL · Prompt-Injection Filter · Human Approvals"]
    L6["6. Auditability\nImmutable audit_logs + X-Correlation-Id"]

    Client --> L1 --> L2 --> L3 --> L4 --> L5 --> L6
```

---

## 2. Authentication & Session Security **[Implemented]**

**Source**: `apps/api/src/modules/auth/auth.routes.ts`, `apps/api/src/middleware/auth.ts`, `apps/api/src/server.ts`

- **Password Hashing**: Passwords are hashed using `bcryptjs` (`bcrypt.hash` / `bcrypt.compare`). Plaintext passwords are never logged or returned.
- **Access Token (JWT)**: Signed with HS256 using `JWT_ACCESS_SECRET` (`env.jwtAccessExpiresIn`, default `15m`). Claims include `sub`, `orgId`, `role`, `email`, `firstName`, `lastName`.
- **Production Secret Guard**: `apps/api/src/server.ts` refuses to boot in `NODE_ENV=production` with `REQUIRE_POSTGRES=true` if `JWT_ACCESS_SECRET` or `JWT_REFRESH_SECRET` contain default development strings.
- **Active Account Re-Verification**: On every authenticated request, `requireAuth` queries `users(is_active, organization_id)` so deactivated users are immediately rejected (`401 UNAUTHORIZED`) even before their JWT expires.
- **Refresh-Token Rotation & Reuse Detection**:
  - Refresh tokens are 48-byte cryptographically random hex values (`crypto.randomBytes(48)`), persisted only as SHA-256 hashes in `refresh_tokens`.
  - Every `POST /api/v1/auth/refresh` revokes the presented token and issues a successor within the same `family_id`.
  - If a previously revoked token is replayed, the API revokes the entire `family_id` and returns `401 TOKEN_REUSE_DETECTED`.
- **Password Reset**: `password_reset_tokens` stores SHA-256 hashed single-use tokens with expiration (`expires_at`) and `used_at` tracking.

---

## 3. Authorization (RBAC & Resource-Level Visibility) **[Implemented]**

**Source**: `apps/api/src/middleware/auth.ts`, `apps/api/src/modules/analytics/analytics.routes.ts`

| Role Code | Scope | Key Permissions | Dashboard Scope |
|---|---|---|---|
| `crm_admin` | Organization-wide | `*` (wildcard; users, settings, audit logs, all CRM & AI) | `organization` (org KPIs + `orgSummary` + full rep leaderboard) |
| `sales_manager` | Managed & assigned teams + own | Full CRM read/write/delete, pipelines, automations, analytics, forecast, teams, `audit:read`, `ai:approve` | `team` (team KPIs + team-only rep performance, no `orgSummary`) |
| `sales_rep` | Own records + team records + opportunity collaborations | Leads/Contacts/Companies/Opps/Activities read/write, stage transitions, `analytics:read`, `forecast:read`, `ai:use`, `ai:approve` | `personal` (own deals/leads/activities only; `repPerformance: []`) |
| `marketing_user` | Org leads/contacts + own activities | Leads/Contacts/Imports/Duplicates/Automations, `analytics:read`, `rag:write` (NO `opportunities:*` or `forecast:read`) | `marketing` (lead KPIs & sources; `totalOpportunities: 0`) |
| `support_user` | Customer contacts/companies/activities | `contacts:read/write`, `companies:read`, `opportunities:read`, `activities:read/write`, `ai:use`, `rag:read` (NO `leads:*`, `analytics:read`) | `403 FORBIDDEN` on `/analytics/dashboard`; redirected to Support workspace UI |

- **Resource-Level Enforcement**: `buildVisibilityClause` and analytics scope helpers (`buildLeadScope`, `buildOpportunityScope`, `buildActivityScope`) enforce ownership, team membership (`team_memberships` + `teams.manager_id`), and `opportunity_team_members` in SQL—never relying on frontend hiding.

---

## 4. Multi-Tenant Isolation **[Implemented]**

- **Single Source of Tenant Identity**: `req.user.organizationId` is extracted solely from the verified JWT and matched against `users.organization_id` in PostgreSQL.
- **Mandatory Predicate**: All tenant-owned queries filter by `organization_id = $1`. Cross-tenant resource access (e.g., Globex Admin requesting or editing an Acme Lead, Opportunity, Activity, or Knowledge Document) returns `404 NOT_FOUND` rather than leaking record existence.
- **Cross-Reference Validation**: Operations that link entities (e.g., `PATCH /opportunities/:id` setting `companyId` or `primaryContactId`, or `POST /contacts/:id/companies`) explicitly verify that referenced foreign entities belong to the caller's `organization_id`.
- **Automated Verification**: Tested continuously in `apps/api/src/__tests__/clientsphere.test.ts`, `security_and_edge_cases.test.ts`, and `crm_enhancements.test.ts`.

---

## 5. API, Input, CORS & Webhook Security **[Implemented]**

- **Input Validation**: All request bodies are validated with **Zod**; all database queries use positional parameters (`$1..$N`) preventing SQL injection.
- **CORS (`apps/api/src/app.ts`)**: Parses comma-separated `CORS_ORIGIN` into an exact allowlist (trailing slashes normalized). Rejects untrusted origins (`callback(null, false)`); never uses wildcard `*` with `credentials: true`.
- **Security Headers**:
  - Express: `helmet({ contentSecurityPolicy: false })`.
  - Vercel (`apps/web/vercel.json`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- **Rate Limiting**: `express-rate-limit` enforces 300 requests/minute per IP in non-test environments (`trust proxy = 1`).
- **Webhook HMAC & Replay Protection (`integrations.routes.ts`)**: Inbound webhooks verify `HMAC-SHA256` signatures using `crypto.timingSafeEqual` against `WEBHOOK_SIGNING_SECRET` and deduplicate via `UNIQUE(organization_id, source, external_event_id)` in `webhook_events`.
- **Secrets Management**: Secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `WEBHOOK_SIGNING_SECRET`, `LEAD_CAPTURE_TOKEN`, `DATABASE_URL`, `REDIS_URL`, optional `AI_API_KEY`) are injected exclusively via environment variables (`render.yaml` `generateValue: true` / `sync: false`) and never committed to Git.

---

## 6. AI Security Boundaries **[Implemented]**

**Source**: `apps/api/src/ai/security.ts`, `apps/api/src/ai/rag.ts`, `apps/api/src/ai/agent.ts`

- **Prompt-Injection Detection**: `detectPromptInjection()` blocks instruction override, system-prompt exfiltration, RBAC/tenant bypass, raw SQL execution, and `<script>` / `javascript:` payloads before any AI execution or tool call.
- **Indirect Prompt-Injection Stripping**: `stripIndirectInjectionFromChunk()` redacts untrusted override directives inside retrieved RAG chunks.
- **Output Sanitization**: `sanitizeOutputText()` strips script tags and inline event handlers.
- **Pre-Retrieval Tenant & Role Filtering**: `retrieveAuthorizedKnowledge()` filters `knowledge_documents` by `organization_id`, `deleted_at IS NULL`, `is_revoked = FALSE`, `retention_until`, and `allowed_roles ? user.roleCode` **before** ranking similarity.
- **Human-in-the-Loop Write Gate**: Consequential agent write tools (`create_followup_task`, `update_lead_status`, `draft_sandbox_email`) cannot execute autonomously—they persist pending records in `ai_approvals` and require explicit `ai:approve` authorization with idempotency protection against replay.

---

## 7. Audit Logging **[Implemented]**

**Source**: `apps/api/src/middleware/audit.ts`, `audit_logs` table

Security-relevant and mutating actions (`auth.login_failed`, `lead.created`, `lead.converted`, `opportunity.updated`, `opportunity.stage_changed`, `activity.updated`, `ai.approval_executed`, etc.) write immutable records containing `organization_id`, `actor_id`, `actor_role`, `action`, `resource_type`, `resource_id`, `correlation_id`, `ip_address`, `changes` JSONB, and `status`.

---

## 8. Implemented Controls vs. Future Recommendations

| Security Control | Current Status | Recommendation for Enterprise Production Scale |
|---|---|---|
| JWT + Refresh Rotation + Reuse Detection | **[Implemented]** | Move browser token storage from `localStorage` (`apps/web/src/lib/api.ts`) to `HttpOnly; Secure; SameSite=Lax` cookies to eliminate XSS token theft risk **[Planned]**. |
| Application-Layer `organization_id` Filtering | **[Implemented]** | Add PostgreSQL Row-Level Security (RLS) policies with per-transaction `SET LOCAL app.current_org_id` as a second database-level defense **[Planned]**. |
| In-Memory `express-rate-limit` (300 req/min) | **[Implemented]** | Back rate limiting with Redis/Valkey store if scaling Express beyond 1 replica **[Planned]**. |
| Helmet + Vercel Security Headers | **[Implemented]** | Enable a strict Content-Security-Policy (CSP) header tailored to Next.js nonces **[Planned]**. |
| Regex Prompt-Injection & Output Filter | **[Implemented]** | Supplement with model-level classifier/guardrails if enabling live `openai_compatible` LLMs **[Planned]**. |
| MFA / SSO (SAML / OIDC) | **[Planned]** | Add OIDC/SAML enterprise SSO and TOTP MFA for `crm_admin` accounts. |
