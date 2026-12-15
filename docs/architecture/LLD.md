# ClientSphere — Low-Level Design (LLD)

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

---

## 1. Frontend Module Organization (`apps/web/src`)

The frontend is built with **Next.js 15 App Router**, **React 19**, **TypeScript**, **Tailwind CSS**, **TanStack Query v5**, and **Recharts**.

| Directory / File | Responsibility |
|---|---|
| `apps/web/src/lib/api.ts` | Centralized `apiFetch(path, options)` HTTP client. Injects `Authorization: Bearer <accessToken>` from `localStorage`, handles `401` responses by calling `POST /api/v1/auth/refresh` once (with in-flight deduplication), persists rotated tokens, and raises typed errors. |
| `apps/web/src/lib/providers.tsx` | `AppProviders` & `useApp()` context providing `QueryClientProvider`, authenticated `user` session state (`loginSession`, `logoutSession`), light/dark theme toggle, and global toast notifications. |
| `apps/web/src/components/AppShell.tsx` | Persistent responsive shell: collapsible role-aware sidebar, global search (`GET /api/v1/admin/search`), notifications drawer, theme switcher, organization indicator, and user profile menu. |
| `apps/web/src/components/UiPrimitives.tsx` | Shared enterprise UI primitives (`KpiCard`, `StatusBadge`, `LoadingSkeleton`, `EmptyState`, `formatCurrency`). |
| `apps/web/src/components/ActivitiesView.tsx` | Reusable list/creation view used by `/activities`, `/tasks`, `/calls`, `/emails`, and `/calendar`, with clickable subject links routing to each type's detail route and inline `Complete` mutation. |
| `apps/web/src/components/ActivityDetailView.tsx` | Reusable detail & inline edit component rendered by `/activities/[id]`, `/tasks/[id]`, `/calls/[id]`, `/emails/[id]`, and `/calendar/[id]`. Displays core metadata, status transition buttons, Contact/Company/Opportunity links, and call/email-specific sections. |
| `apps/web/src/app/*/page.tsx` | 30 static pages + 9 dynamic detail routes (`/leads/[id]`, `/contacts/[id]`, `/companies/[id]`, `/opportunities/[id]`, `/activities/[id]`, `/tasks/[id]`, `/calls/[id]`, `/emails/[id]`, `/calendar/[id]`). |

---

## 2. Backend Module Organization (`apps/api/src`)

The Express API follows a vertical-slice modular structure mounted under `/api/v1` in `apps/api/src/app.ts`:

```text
apps/api/src/
├── app.ts                    # Express app factory, middleware stack, /health, /ready, /api/docs, /api/v1
├── server.ts                 # Startup bootstrap: secret check, migrations, seed, Redis check, recovery sweep, graceful shutdown
├── config/
│   ├── env.ts                # Centralized typed environment configuration
│   ├── logger.ts             # Structured JSON logger
│   └── redis.ts              # ioredis client, buildRedisOptions, BULLMQ_LOW_MEMORY_DEFAULTS, checkRedisHealth, closeRedis
├── db/
│   ├── client.ts             # DbClient abstraction: PgAdapter (pg.Pool) & PGliteAdapter
│   ├── migrate.ts            # Ordered SQL migration runner (schema_migrations table)
│   └── seed.ts               # Idempotent synthetic multi-tenant seed (Acme & Globex) + computeDeterministicEmbedding
├── middleware/
│   ├── auth.ts               # ROLE_PERMISSIONS, requireAuth, requirePermission, requireRoles, buildVisibilityClause
│   ├── audit.ts              # recordAuditLog() writer to audit_logs
│   ├── correlation.ts        # X-Correlation-Id assignment & response header
│   └── idempotency.ts        # Idempotency-Key deduplication backed by idempotency_keys table
├── utils/
│   ├── errors.ts             # AppError class & Express errorHandler (maps ZodError, PostgreSQL 23505/23503/22P02)
│   └── normalize.ts          # normalizeEmail, normalizePhone, normalizeDomain, normalizeName, computeLeadScore
├── ai/
│   ├── provider.ts           # generateCompletion() — deterministic mock vs. openai_compatible
│   ├── rag.ts                # chunkText, cosineSimilarity, ingestKnowledgeDocument, retrieveAuthorizedKnowledge
│   ├── agent.ts              # CRM_AGENT_TOOLS, startFollowupAgent, decideAgentApproval
│   ├── security.ts           # detectPromptInjection, sanitizeOutputText, stripIndirectInjectionFromChunk
│   └── evalRunner.ts         # 7-case golden evaluation harness (npm run eval:ai)
└── modules/
    ├── auth/auth.routes.ts
    ├── leads/leads.routes.ts
    ├── contacts/contacts.routes.ts
    ├── companies/companies.routes.ts
    ├── opportunities/opportunities.routes.ts
    ├── activities/activities.routes.ts
    ├── imports/imports.routes.ts
    ├── automations/{automations.routes.ts, automation.engine.ts}
    ├── analytics/analytics.routes.ts
    ├── integrations/integrations.routes.ts
    ├── admin/admin.routes.ts
    └── ai/ai.routes.ts
```

---

## 3. Express Middleware Pipeline (`apps/api/src/app.ts`)

Every incoming request passes through the following deterministic middleware chain:

1. `app.set('trust proxy', 1)` — Accurately resolves client IPs behind Render/Vercel reverse proxies.
2. `helmet({ contentSecurityPolicy: false })` — Sets HTTP security headers.
3. `cors({ origin, credentials: true })` — Exact-match allowlist parsed from comma-separated `CORS_ORIGIN` (no wildcard `*`).
4. `express.json({ limit: '5mb' })` — Bounded JSON body parsing (supports CSV payloads up to 5 MB).
5. `correlationMiddleware` (`middleware/correlation.ts`) — Reuses incoming `X-Correlation-Id` or generates a UUIDv4, attaches `req.correlationId`, and echoes it in the response header.
6. `rateLimit({ windowMs: 60_000, max: 300 })` — Enabled in non-test environments (`env.nodeEnv !== 'test'`).
7. **Route-level middleware**:
   - `requireAuth` (`middleware/auth.ts`): Verifies JWT, checks `users.is_active = TRUE` for `(payload.sub, payload.orgId)`, loads team IDs from both `team_memberships` and `teams.manager_id`, and sets `req.user`.
   - `requirePermission(perm)` / `requireRoles(...roles)`: Enforces `ROLE_PERMISSIONS[req.user.roleCode]`.
   - `idempotencyMiddleware` (`middleware/idempotency.ts`): Applied to `POST /api/v1/leads` and `POST /api/v1/leads/:id/convert`.
8. `errorHandler` (`utils/errors.ts`): Central error translator returning `{ error: { code, message, details?, correlationId } }`.

---

## 4. Authentication & Refresh-Token Rotation Flow

**Source**: `apps/api/src/modules/auth/auth.routes.ts`, `apps/api/src/middleware/auth.ts`

```mermaid
sequenceDiagram
    participant C as Client (apps/web)
    participant A as Express Auth Router
    participant DB as PostgreSQL

    C->>A: POST /api/v1/auth/login {email, password}
    A->>DB: SELECT user + role + org WHERE LOWER(email) = $1
    A->>A: bcrypt.compare(password, password_hash)
    A->>A: Sign HS256 JWT (sub, orgId, role, email, firstName, lastName)
    A->>A: Generate 48-byte refresh token + familyId
    A->>DB: INSERT refresh_tokens (SHA-256 token_hash, family_id, expires_at)
    A-->>C: 200 {accessToken, refreshToken, user}

    Note over C,DB: Later, access token expires -> 401
    C->>A: POST /api/v1/auth/refresh {refreshToken}
    A->>DB: SELECT refresh_tokens WHERE token_hash = sha256(refreshToken)
    alt Token already revoked (Reuse Detected!)
        A->>DB: UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1
        A-->>C: 401 TOKEN_REUSE_DETECTED
    else Valid active token
        A->>DB: BEGIN: Revoke old token (replaced_by = newId) + INSERT new token in same family_id
        A-->>C: 200 {accessToken, refreshToken}
    end
```

---

## 5. RBAC & Tenant-Context Propagation

**Source**: `apps/api/src/middleware/auth.ts`

- **Server-Derived Tenant Context**: `req.user.organizationId` is read exclusively from the verified JWT and re-validated against `users(id, organization_id)` in `requireAuth`. Client-supplied `organizationId` fields are never trusted.
- **Resource Visibility (`buildVisibilityClause`)**:
  - `crm_admin`: Returns `TRUE` (all rows within `organization_id`).
  - `marketing_user`: Returns `TRUE` when `options.openToMarketing` is set (e.g., leads, contacts).
  - `support_user`: Returns `TRUE` when `options.openToSupport` is set (e.g., contacts, companies).
  - `sales_manager` / `sales_rep`: Restricts to `owner_id = $userId OR owner_id IS NULL OR team_id = ANY($teamIds::uuid[])`, plus `EXISTS (SELECT 1 FROM opportunity_team_members ...)` when `options.allowOpportunityTeam` is enabled.

---

## 6. Core CRM Workflows

### 6.1 Lead Lifecycle & Explainable Scoring
**Source**: `apps/api/src/modules/leads/leads.routes.ts`, `apps/api/src/utils/normalize.ts`
- On `POST /api/v1/leads` (protected by `idempotencyMiddleware`), Express normalizes email (`normalizeEmail`), phone (`normalizePhone`), domain (`normalizeDomain`), and name (`normalizeName`).
- `computeLeadScore(...)` computes an integer score `0–100` with transparent `score_factors` JSONB (company email domain, executive job title, estimated value, phone presence, referral/enterprise source).
- Updates via `PATCH /api/v1/leads/:id` record field-level diffs in `lead_history`, enforce optimistic locking when `version` is supplied, and dispatch `lead_status_changed` to `automation.engine.ts`.

### 6.2 Transactional Lead-to-Opportunity Conversion
**Source**: `apps/api/src/modules/leads/leads.routes.ts` (`POST /:id/convert`)

```mermaid
sequenceDiagram
    participant U as User (Sales Rep / Manager)
    participant API as leads.routes.ts
    participant DB as PostgreSQL (Single Transaction)
    participant Auto as automation.engine.ts

    U->>API: POST /api/v1/leads/:id/convert (Idempotency-Key)
    API->>DB: BEGIN TRANSACTION
    API->>DB: SELECT lead WHERE id=$1 AND organization_id=$org AND visibility
    alt Already converted
        API-->>U: 409 ALREADY_CONVERTED
    end
    API->>DB: Find or INSERT companies (by normalized_domain / name)
    API->>DB: Find or INSERT contacts (by normalized_email)
    API->>DB: INSERT contact_companies ON CONFLICT DO NOTHING
    API->>DB: Resolve default pipeline + first stage -> INSERT opportunities
    API->>DB: INSERT opportunity_team_members (owner) + opportunity_stage_history
    API->>DB: UPDATE leads SET status='converted', converted_*_id, converted_at=NOW()
    API->>DB: INSERT lead_history + audit_logs
    API->>DB: COMMIT
    API->>Auto: dispatchAutomationEvent('opportunity_created')
    API-->>U: 201 {contact, company, opportunity}
```

### 6.3 Opportunity Editing & Kanban Stage Transitions
**Source**: `apps/api/src/modules/opportunities/opportunities.routes.ts`, `apps/web/src/app/opportunities/[id]/page.tsx`, `apps/web/src/app/pipeline/page.tsx`

- **General Deal Editing (`PATCH /api/v1/opportunities/:id`)**: Validates `amount >= 0`, `probability 0–100`, `expectedCloseDate (YYYY-MM-DD)`, `forecastCategory`, `companyId`, `primaryContactId`, `stageId`, `competitorInfo`, and `description`. Verifies `version` for optimistic concurrency (`409 OPTIMISTIC_LOCK_CONFLICT`), verifies `companyId`/`primaryContactId` belong to the same `organization_id`, and if `stageId` changed, validates same-pipeline membership and logs `opportunity_stage_history` inside `db.transaction`. Frontend invalidates `['opportunity', id]`, `['opp-intel', id]`, `['opportunities']`, `['kanban']`, `['forecast']`, and `['dashboard']`.
- **Kanban Drag-and-Drop (`PATCH /api/v1/opportunities/:id/stage`)**: Dedicated transition endpoint used by `apps/web/src/app/pipeline/page.tsx`.

```mermaid
sequenceDiagram
    participant UI as Pipeline Kanban (apps/web)
    participant API as opportunities.routes.ts
    participant DB as PostgreSQL Transaction
    participant Auto as automation.engine.ts

    UI->>API: PATCH /api/v1/opportunities/:id/stage {stageId, version?}
    API->>DB: BEGIN
    API->>DB: Verify opportunity visibility + optimistic lock version
    API->>DB: Verify target stage belongs to same organization & pipeline
    API->>DB: Compute status ('open'|'won'|'lost') & actual_close_date
    API->>DB: UPDATE opportunities SET stage_id, probability, status, version = version + 1
    API->>DB: INSERT opportunity_stage_history (from_stage_id -> to_stage_id, duration_hours)
    API->>DB: INSERT audit_logs ('opportunity.stage_changed')
    API->>DB: COMMIT
    API->>Auto: dispatchAutomationEvent('opportunity_stage_changed')
    API-->>UI: 200 {data: updatedOpportunity}
```

### 6.4 Contact-Company Many-to-Many Model
**Source**: `apps/api/src/modules/contacts/contacts.routes.ts`, `apps/web/src/app/contacts/page.tsx`, `apps/web/src/app/contacts/[id]/page.tsx`
- `contacts.job_title` stores the person's general professional title (independently created and inline-editable via `PATCH /api/v1/contacts/:id`).
- `contact_companies` stores per-company associations (`contact_id`, `company_id`, `relationship_role`, `is_primary`) with `UNIQUE (organization_id, contact_id, company_id)`.
- Linking (`POST /api/v1/contacts/:id/companies`) and unlinking (`DELETE /api/v1/contacts/:id/companies/:companyId`) never overwrite `contacts.job_title`, preserving distinct roles across multiple companies.

### 6.5 Activity Detail Lifecycle
**Source**: `apps/api/src/modules/activities/activities.routes.ts`, `apps/web/src/components/ActivityDetailView.tsx`
- All activity types (`task`, `call`, `email`, `meeting`, `followup`, `note`) share a unified parent row in `activities` with optional 1:1 extension rows in `tasks`, `calls`, and `email_activities`.
- `GET /api/v1/activities/:id` joins assignee, contact, company, opportunity, lead, and all 3 type-specific extension tables scoped to `organization_id`.
- `PATCH /api/v1/activities/:id` updates core fields and type-specific `callMeta` / `emailMeta` transactionally without allowing `activity_type` mutation, automatically managing `completed_at` on transitions to/from `'completed'`.

---

## 7. Analytics & Role-Scoped Dashboard Implementation

**Source**: `apps/api/src/modules/analytics/analytics.routes.ts`, `apps/web/src/app/dashboard/page.tsx`

```mermaid
sequenceDiagram
    participant UI as DashboardPage (apps/web)
    participant API as analytics.routes.ts
    participant DB as PostgreSQL

    UI->>API: GET /api/v1/analytics/dashboard (Bearer JWT)
    API->>API: requirePermission('analytics:read') (support_user -> 403)
    API->>API: getScopeForUser(req.user) -> organization | team | personal | marketing
    API->>API: Build SQL clauses: buildLeadScope, buildOpportunityScope, buildActivityScope
    par Parallel Scoped Queries
        API->>DB: Lead KPIs & Lead Sources (leadScope)
        API->>DB: Opportunity KPIs, Stage Dist, Monthly Trends (oppScope)
        API->>DB: Activity Counts, Upcoming & Recent Activities (actScope)
        API->>DB: Rep Performance (Admin=all org, Manager=team only, Rep/Marketing=[])
        API->>DB: orgSummary (Admin only; null for all other roles)
    end
    API-->>UI: 200 {scope, roleCode, orgSummary, kpis, charts, activities, assumptions}
    UI->>UI: Render tailored layout for organization / team / personal / marketing
```

---

## 8. Stateful AI Agent & Human-in-the-Loop Approval Flow

**Source**: `apps/api/src/ai/agent.ts`, `apps/api/src/modules/ai/ai.routes.ts`

```mermaid
sequenceDiagram
    participant U as User
    participant API as ai.routes.ts + agent.ts
    participant DB as PostgreSQL

    U->>API: POST /api/v1/ai/agents/followup-plan {goal, minScore}
    API->>API: detectPromptInjection(goal)
    API->>DB: INSERT agent_executions (status='running', max_iterations=8)
    API->>DB: Node 1: interpret_request -> INSERT agent_checkpoints (step 1)
    API->>DB: Node 2: search_authorized_leads (RBAC + visibility) -> checkpoint (step 2)
    API->>DB: Node 3: prepare_proposals -> INSERT ai_approvals (status='pending', idempotency_key)
    API->>DB: UPDATE agent_executions SET status='awaiting_approval' -> checkpoint (step 3)
    API-->>U: 201 {execution, pendingApprovals}

    Note over U,DB: User reviews proposed write actions in UI
    U->>API: POST /api/v1/ai/agents/approvals/:id/decide {decision: 'approve'|'reject'}
    API->>API: requirePermission('ai:approve')
    API->>DB: Lock/check ai_approvals (status must be 'pending'; replay -> 409)
    alt Approved
        API->>DB: Execute write tool (e.g. create_followup_task -> INSERT activities + tasks)
        API->>DB: UPDATE ai_approvals SET status='executed', execution_result
        API->>DB: INSERT audit_logs ('ai.approval_executed')
    else Rejected
        API->>DB: UPDATE ai_approvals SET status='rejected'
    end
    API-->>U: 200 {approval, executionResult}
```

---

## 9. Redis/Valkey Integration & Automation Recovery

**Source**: `apps/api/src/config/redis.ts`, `apps/api/src/modules/automations/automation.engine.ts`, `apps/api/src/server.ts`

- **Connection Builder (`buildRedisOptions`)**: Inspects URL scheme—plain `redis://` (Render internal Valkey) does not force TLS; `rediss://` (external/Upstash) enables TLS with CA verification (`rejectUnauthorized: true` unless explicitly overridden). Uses bounded exponential backoff `Math.min(times * 250, 5000)`.
- **Strict Production Enforcement**: When `REQUIRE_REDIS=true`, startup (`server.ts`) and `/ready` (`app.ts`) verify `checkRedisHealth() === 'connected'` and fail fast / return `503` if unavailable rather than silently substituting memory.
- **PostgreSQL-Backed Recovery (`recoverInterruptedAutomationExecutions`)**: Because Render Free Valkey has 25 MB RAM and no persistence, authoritative automation state is written to `automation_executions` in PostgreSQL. On startup, `server.ts` runs `recoverInterruptedAutomationExecutions()`, querying up to 25 rows with `status IN ('queued', 'retrying') AND attempt_count < max_attempts` for active rules and re-executing them idempotently without re-running completed, failed, or loop-skipped executions.

---

## 10. Error Handling, Validation & Concurrency

- **Validation**: Every write route parses `req.body` with **Zod** (`z.object(...)`). Invalid payloads throw `ZodError`, which `errorHandler` (`apps/api/src/utils/errors.ts`) maps to HTTP `400 VALIDATION_ERROR` with structured field issues.
- **Database Error Translation**: PostgreSQL error codes `23505` (unique violation) -> `409 CONFLICT`, `23503` (foreign key violation) -> `400 INVALID_REFERENCE`, `22P02` (invalid UUID syntax) -> `400 INVALID_ID`.
- **Optimistic Locking**: `leads` and `opportunities` carry an integer `version` column incremented on every update. Callers supplying `version` receive `409 OPTIMISTIC_LOCK_CONFLICT` if another user modified the record concurrently.
- **Idempotency**: `idempotencyMiddleware` (`apps/api/src/middleware/idempotency.ts`) caches `(organization_id, key, endpoint)` responses in `idempotency_keys` (24-hour TTL), preventing duplicate lead creation or conversion on network retries. `import_jobs` and `ai_approvals` also enforce unique `(organization_id, idempotency_key)` constraints at the database level.
