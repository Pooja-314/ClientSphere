# ClientSphere — API Design

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

---

## 1. API Architecture

ClientSphere exposes two HTTP JSON APIs:

1. **Primary Business API (`apps/api`)** **[Implemented]**: Express 4 REST API mounted under `/api/v1/*`, plus operational probes (`/health`, `/ready`) and live OpenAPI 3.0 / Swagger UI documentation (`/api/docs`, `/api/docs.json`).
2. **Intelligence Microservice API (`services/intelligence`)** **[Implemented — Standalone / Co-deployed]**: FastAPI service exposing `/health`, `/ready`, and 3 analytical/processing endpoints under `/api/v1/*` on internal port `8000`.

### Request Lifecycle

```mermaid
flowchart LR
    Req["HTTP Request"] --> H["Helmet + CORS Allowlist"]
    H --> J["JSON Parser (5MB limit)"]
    J --> C["Correlation ID (X-Correlation-Id)"]
    C --> R["Rate Limiter (300 req/min)"]
    R --> A["requireAuth (JWT + Active User + Teams)"]
    A --> P["requirePermission / requireRoles"]
    P --> I["idempotencyMiddleware (selected POSTs)"]
    I --> Z["Zod Input Validation"]
    Z --> Hdl["Route Handler + Tenant SQL"]
    Hdl --> Res["JSON Response / errorHandler"]
```

---

## 2. Authentication & Common Headers

- **Authentication**: All `/api/v1/*` endpoints require `Authorization: Bearer <accessToken>` **except**:
  - `POST /api/v1/auth/login`, `/register`, `/refresh`, `/password-reset/request`, `/password-reset/confirm`
  - `POST /api/v1/integrations/lead-capture` (uses `x-lead-capture-token` header)
  - `POST /api/v1/integrations/webhooks/:source` (uses HMAC-SHA256 `x-clientsphere-signature` header)
- **Correlation Tracing**: Supply `X-Correlation-Id` (or let the server generate a UUIDv4); returned on every response and logged in `audit_logs`.
- **Idempotency**: Supply `Idempotency-Key` on `POST /api/v1/leads` and `POST /api/v1/leads/:id/convert` (or `idempotencyKey` in body on `POST /api/v1/imports/execute`).

---

## 3. Complete Express REST Endpoint Inventory (`/api/v1`)

### 3.1 Operational & Documentation Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Liveness probe (`{ status: "ok", service, timestamp }`) |
| `GET` | `/ready` | Public | Readiness probe verifying PostgreSQL `SELECT 1` and Redis `PING` (`503` if degraded when `REQUIRE_REDIS=true`) |
| `GET` | `/api/docs` | Public | Swagger UI interactive documentation |
| `GET` | `/api/docs.json` | Public | OpenAPI 3.0 JSON specification |

### 3.2 Authentication (`/api/v1/auth`) — `auth.routes.ts`

| Method | Path | Auth / Permission | Purpose |
|---|---|---|---|
| `POST` | `/auth/login` | Public | Email/password authentication -> `{ accessToken, refreshToken, user }` |
| `POST` | `/auth/register` | Public | Onboard new organization + `crm_admin` user + default roles, statuses, and pipeline |
| `POST` | `/auth/refresh` | Public | Rotate refresh token; revokes entire `family_id` on reuse (`401 TOKEN_REUSE_DETECTED`) |
| `POST` | `/auth/logout` | `requireAuth` | Revoke active refresh token(s) |
| `POST` | `/auth/password-reset/request` | Public | Generate one-time SHA-256 hashed password reset token |
| `POST` | `/auth/password-reset/confirm` | Public | Validate token and update bcrypt password hash |
| `GET` | `/auth/me` | `requireAuth` | Return authenticated user profile, role, organization, and team IDs |

### 3.3 Leads (`/api/v1/leads`) — `leads.routes.ts`

| Method | Path | Permission | Notes |
|---|---|---|---|
| `GET` | `/leads` | `leads:read` | Pagination (`page`, `limit`), filters (`status`, `source`, `search`, `ownerId`), visibility-scoped |
| `GET` | `/leads/statuses` | `leads:read` | Configurable org lead statuses from `lead_status_configs` |
| `POST` | `/leads` | `leads:write` | `idempotencyMiddleware`; normalizes fields, computes explainable score, dispatches `lead_created` |
| `GET` | `/leads/:id` | `leads:read` | Lead detail + `lead_history` + `notes` + `activities` |
| `PATCH` | `/leads/:id` | `leads:write` | Updates fields, optimistic lock `version`, logs `lead_history`, dispatches `lead_status_changed` |
| `POST` | `/leads/:id/notes` | `leads:write` | Attach note to lead |
| `POST` | `/leads/:id/convert` | `leads:convert` | `idempotencyMiddleware`; transactional conversion into Contact + Company + Opportunity |
| `DELETE` | `/leads/:id` | `leads:delete` | Soft-delete (`deleted_at = NOW()`) with safeguard against converted leads |

### 3.4 Contacts (`/api/v1/contacts`) — `contacts.routes.ts`

| Method | Path | Permission | Notes |
|---|---|---|---|
| `GET` | `/contacts` | `contacts:read` | Paginated list with aggregated `companies` array (including `relationshipRole`) |
| `POST` | `/contacts` | `contacts:write` | Creates contact (`jobTitle` independent of company associations) + optional `companyLinks` |
| `GET` | `/contacts/:id` | `contacts:read` | Contact detail + associated companies + opportunities + activities |
| `PATCH` | `/contacts/:id` | `contacts:write` | Independently edits `jobTitle`, phone, department, consent flags without altering `contact_companies` |
| `POST` | `/contacts/:id/companies` | `contacts:write` | Links contact to a company with `relationshipRole` and `isPrimary` |
| `DELETE` | `/contacts/:id/companies/:companyId` | `contacts:write` | Removes specific company association |

### 3.5 Companies (`/api/v1/companies`) — `companies.routes.ts`

| Method | Path | Permission | Notes |
|---|---|---|---|
| `GET` | `/companies` | `companies:read` | Paginated, searchable list of org companies |
| `POST` | `/companies` | `companies:write` | Creates company with normalized domain |
| `GET` | `/companies/:id` | `companies:read` | Company profile + associated contacts + opportunities + activities |

### 3.6 Opportunities & Pipeline (`/api/v1/opportunities`) — `opportunities.routes.ts`

| Method | Path | Permission | Notes |
|---|---|---|---|
| `GET` | `/opportunities/pipelines` | `pipelines:read` | Lists org pipelines with ordered `stages` |
| `GET` | `/opportunities/kanban` | `opportunities:read` | Returns stages with visibility-scoped deals, `totalValue`, and `weightedValue` |
| `GET` | `/opportunities` | `opportunities:read` | Paginated list filtered by `status`, `pipelineId`, `stageId`, `search` |
| `POST` | `/opportunities` | `opportunities:write` | Creates deal + owner in `opportunity_team_members` + initial stage history |
| `GET` | `/opportunities/:id` | `opportunities:read` | Opportunity detail + `teamMembers` + `stageHistory` |
| `PATCH` | `/opportunities/:id` | `opportunities:write` | Edits name, amount, probability, close date, stage, forecast category, company, contact, competitor info, description (`version` optimistic lock) |
| `PATCH` | `/opportunities/:id/stage` | `opportunities:stage` | Controlled Kanban stage transition + duration calculation + `opportunity_stage_changed` automation |
| `POST` | `/opportunities/:id/team` | `opportunities:write` | Adds collaborator (`userId`, `memberRole`, `splitPercent`) |
| `DELETE` | `/opportunities/:id/team/:userId` | `opportunities:write` | Removes collaborator |

### 3.7 Activities (`/api/v1/activities`) — `activities.routes.ts`

| Method | Path | Permission | Notes |
|---|---|---|---|
| `GET` | `/activities` | `activities:read` | Filters by `type` (`task`, `call`, `email`, `meeting`, `followup`, `note`), `status`, `overdueOnly` |
| `POST` | `/activities` | `activities:write` | Transactional insert into `activities` + 1:1 `tasks`/`calls`/`email_activities` |
| `GET` | `/activities/:id` | `activities:read` | Full activity detail with assignee, contact, company, opportunity, lead, and type-specific metadata |
| `PATCH` | `/activities/:id` | `activities:write` | Transactional edit of subject, description, priority, status, dueAt, and `callMeta`/`emailMeta` (preserves `activity_type`) |
| `PATCH` | `/activities/:id/status` | `activities:write` | Fast status transition (e.g., Mark Completed) |

### 3.8 Analytics & Forecasting (`/api/v1/analytics`) — `analytics.routes.ts`

| Method | Path | Permission | Role-Scoping Behavior |
|---|---|---|---|
| `GET` | `/analytics/dashboard` | `analytics:read` | Returns `scope` (`organization` / `team` / `personal` / `marketing`), `orgSummary` (Admin only), scoped `kpis`, `charts`, and `activities` |
| `GET` | `/analytics/forecast` | `forecast:read` | Role-scoped forecast summary (`actualClosedRevenue`, `weightedOpenPipeline`, `predictedTotalRevenue`), `categories`, and `deals` |

### 3.9 Imports, Duplicates, Automations, Integrations, Admin & AI

| Module Prefix | Endpoints | Key Permissions |
|---|---|---|
| `/imports` (`imports.routes.ts`) | `GET /jobs`, `POST /preview`, `POST /execute`, `GET /duplicates`, `POST /duplicates/:id/resolve` | `imports:read`, `imports:write`, `duplicates:read`, `duplicates:resolve` |
| `/automations` (`automations.routes.ts`) | `GET /rules`, `POST /rules`, `PATCH /rules/:id/toggle`, `GET /executions`, `POST /test-trigger` | `automations:read`, `automations:write` |
| `/integrations` (`integrations.routes.ts`) | `POST /lead-capture`, `POST /webhooks/:source`, `GET /`, `POST /sandbox/send-email` | Token / HMAC-SHA256 / `integrations:read` / `activities:write` |
| `/admin` (`admin.routes.ts`) | `GET /search`, `GET /notifications`, `PATCH /notifications/:id/read`, `GET/POST /teams`, `GET/POST /users`, `GET /roles`, `GET /audit-logs`, `GET/PATCH /settings` | Authenticated / `teams:*`, `users:read`, `audit:read`, `requireRoles('crm_admin')` |
| `/ai` (`ai.routes.ts`) | `GET /tools`, `POST /assistant`, `POST /email-draft`, `GET /opportunities/:id/intelligence`, `GET/POST/DELETE /knowledge`, `POST /knowledge/search`, `POST /agents/followup-plan`, `GET /agents/executions`, `POST /agents/approvals/:id/decide`, `POST /messages/:id/feedback`, `GET /monitoring` | `ai:use`, `ai:approve`, `rag:read`, `rag:write`, `opportunities:read` |

---

## 4. FastAPI Intelligence Service Endpoints (`services/intelligence/app/main.py`)

| Method | Path | Contract (`schemas/contracts.py`) | Purpose |
|---|---|---|---|
| `GET` | `/health` | — | Liveness check (`{ status: "ok", service: "clientsphere-intelligence" }`) |
| `GET` | `/ready` | — | Readiness check |
| `POST` | `/api/v1/leads/process-csv` | `CsvImportRequest` | CSV validation, email/phone/domain normalization, duplicate detection, explainable lead scoring |
| `POST` | `/api/v1/intelligence/analyze` | `AnalyticsRequest` | Deterministic pipeline conversion, sales velocity, weighted pipeline, baseline forecast, win probability |
| `POST` | `/api/v1/ai/pipeline/ingest` | `KnowledgeIngestRequest` | Document chunking and deterministic 32-dim embedding generation |

---

## 5. Request, Response & Error Contracts

### Example: `PATCH /api/v1/opportunities/:id`

**Request:**
```json
{
  "amount": 425000,
  "probability": 80,
  "expectedCloseDate": "2027-06-15",
  "forecastCategory": "commit",
  "description": "Updated multi-year enterprise license scope.",
  "version": 2
}
```

**Response (`200 OK`):**
```json
{
  "data": {
    "id": "uuid",
    "organization_id": "uuid",
    "name": "Vanguard Global Cloud CRM Rollout",
    "amount": "425000.00",
    "probability": 80,
    "expected_close_date": "2027-06-15T00:00:00.000Z",
    "forecast_category": "commit",
    "version": 3
  }
}
```

### Standard Error Envelope (`apps/api/src/utils/errors.ts`)

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [{ "path": "probability", "message": "Number must be less than or equal to 100" }],
    "correlationId": "a1b2c3d4-..."
  }
}
```

| HTTP Status | Error Codes |
|---|---|
| `400` | `VALIDATION_ERROR`, `INVALID_REFERENCE`, `INVALID_ID`, `EMPTY_CSV`, `STAGE_PIPELINE_MISMATCH` |
| `401` | `UNAUTHORIZED`, `INVALID_TOKEN`, `INVALID_CREDENTIALS`, `TOKEN_REUSE_DETECTED` |
| `403` | `FORBIDDEN`, `ACCOUNT_DISABLED`, `AI_SAFETY_BLOCK` |
| `404` | `NOT_FOUND` (also used intentionally for cross-tenant or non-visible records to avoid existence disclosure) |
| `409` | `CONFLICT`, `OPTIMISTIC_LOCK_CONFLICT`, `ALREADY_CONVERTED`, `ALREADY_DECIDED` |
| `503` | `not_ready` (readiness probe when DB or required Redis is unavailable) |
