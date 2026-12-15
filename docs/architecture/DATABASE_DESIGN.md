# ClientSphere — Database Design

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

All schemas, columns, relationships, constraints, and indexes in this document are derived directly from the three authoritative SQL migration files in `database/migrations/`:

1. `database/migrations/001_core_crm.sql` — **33 tables** (Tenants, Auth, RBAC, Teams, Core CRM, Activities, Notes/Tags, Custom Fields, Audit, Idempotency)
2. `database/migrations/002_imports_automation_integrations.sql` — **7 tables** (CSV Imports, Deduplication, Workflow Automations, External Integrations & Webhooks)
3. `database/migrations/003_ai_rag_agents.sql` — **10 tables** (Versioned Prompts, AI Conversations/Messages, Stateful Agents/Checkpoints/Approvals, RAG Knowledge Base, Evaluation Runs)

Total: **50 domain tables** (plus `schema_migrations` managed by `apps/api/src/db/migrate.ts`).

---

## 1. Entity Relationship Diagrams

### 1.1 Core CRM, Identity & Pipeline Schema (`001_core_crm.sql`)

```mermaid
erDiagram
    organizations ||--o{ roles : "defines"
    organizations ||--o{ users : "contains"
    organizations ||--o{ teams : "contains"
    organizations ||--o{ companies : "owns"
    organizations ||--o{ contacts : "owns"
    organizations ||--o{ leads : "owns"
    organizations ||--o{ pipelines : "configures"
    organizations ||--o{ opportunities : "owns"
    organizations ||--o{ activities : "tracks"
    organizations ||--o{ audit_logs : "records"

    roles ||--o{ role_permissions : "grants"
    permissions ||--o{ role_permissions : "assigned_to"
    roles ||--o{ users : "assigned_to"

    users ||--o{ refresh_tokens : "holds"
    users ||--o{ password_reset_tokens : "requests"
    users ||--o{ team_memberships : "belongs_to"
    teams ||--o{ team_memberships : "has_member"
    users ||--o{ teams : "manages"

    contacts ||--o{ contact_companies : "associated_with"
    companies ||--o{ contact_companies : "associates"

    leads ||--o{ lead_history : "logs_changes"
    leads ||--o{ lead_tags : "tagged_with"
    contacts ||--o{ contact_tags : "tagged_with"
    tags ||--o{ lead_tags : "applied_to"
    tags ||--o{ contact_tags : "applied_to"
    leads }o--o| contacts : "converted_contact_id"
    leads }o--o| companies : "converted_company_id"

    pipelines ||--o{ pipeline_stages : "has_stages"
    pipelines ||--o{ opportunities : "categorizes"
    pipeline_stages ||--o{ opportunities : "current_stage"
    companies ||--o{ opportunities : "account"
    contacts ||--o{ opportunities : "primary_contact"
    opportunities ||--o{ opportunity_team_members : "collaborators"
    users ||--o{ opportunity_team_members : "participates_in"
    opportunities ||--o{ opportunity_stage_history : "tracks_transitions"

    activities ||--o| tasks : "extends_1to1"
    activities ||--o| calls : "extends_1to1"
    activities ||--o| email_activities : "extends_1to1"
    leads ||--o{ activities : "related_lead"
    contacts ||--o{ activities : "related_contact"
    companies ||--o{ activities : "related_company"
    opportunities ||--o{ activities : "related_opportunity"
```

### 1.2 Imports, Deduplication, Automation & Integrations (`002_imports_automation_integrations.sql`)

```mermaid
erDiagram
    organizations ||--o{ import_jobs : "owns"
    import_jobs ||--o{ import_records : "contains_rows"
    organizations ||--o{ duplicate_candidates : "flags"
    organizations ||--o{ automation_rules : "configures"
    automation_rules ||--o{ automation_executions : "triggers"
    organizations ||--o{ integrations : "connects"
    integrations ||--o{ webhook_events : "receives"
```

### 1.3 AI Assistant, RAG Knowledge Base & Stateful Agents (`003_ai_rag_agents.sql`)

```mermaid
erDiagram
    organizations ||--o{ ai_conversations : "scopes"
    users ||--o{ ai_conversations : "initiates"
    ai_conversations ||--o{ ai_messages : "contains"

    organizations ||--o{ agent_executions : "scopes"
    users ||--o{ agent_executions : "triggers"
    agent_executions ||--o{ agent_checkpoints : "persists_steps"
    agent_executions ||--o{ ai_approvals : "requests_human_approval"

    organizations ||--o{ knowledge_documents : "owns"
    knowledge_documents ||--o{ knowledge_chunks : "split_into"
    knowledge_documents ||--o{ embedding_metadata : "indexed_with"

    organizations ||--o{ ai_evaluation_runs : "evaluates"
```

---

## 2. Core Entities & Table Inventory

### Migration 001 — Core CRM & Platform (`001_core_crm.sql`)

| Table | Purpose | Key Columns & Types |
|---|---|---|
| `organizations` | Tenant root entity | `id (UUID PK)`, `name`, `slug (UNIQUE)`, `domain`, `plan`, `settings (JSONB)`, `data_retention_days (>= 30)` |
| `roles` | Tenant-scoped role definitions | `id`, `organization_id`, `code` (`sales_rep`, `sales_manager`, `marketing_user`, `support_user`, `crm_admin`), `UNIQUE(organization_id, code)` |
| `permissions` | Global permission catalog | `id`, `code (UNIQUE)`, `resource`, `action` |
| `role_permissions` | Many-to-many role-permission map | `PRIMARY KEY (role_id, permission_id)` |
| `users` | Tenant user accounts | `id`, `organization_id`, `role_id`, `email`, `password_hash`, `first_name`, `last_name`, `is_active`, `UNIQUE(organization_id, email)` |
| `refresh_tokens` | Rotating session tokens | `token_hash (UNIQUE)`, `family_id`, `expires_at`, `revoked_at`, `replaced_by` |
| `password_reset_tokens` | One-time password reset tokens | `user_id`, `token_hash (UNIQUE)`, `expires_at`, `used_at` |
| `teams` | Sales teams per org | `organization_id`, `name`, `manager_id`, `UNIQUE(organization_id, name)` |
| `team_memberships` | Many-to-many user-team membership | `PRIMARY KEY (team_id, user_id)`, `organization_id`, `role_in_team` (`member`, `lead`, `manager`) |
| `companies` | B2B accounts | `organization_id`, `name`, `domain`, `normalized_domain`, `industry`, `annual_revenue (>= 0)`, `employee_count (>= 0)`, `owner_id`, `team_id`, `version`, `deleted_at` |
| `contacts` | Individual people | `organization_id`, `first_name`, `last_name`, `normalized_name`, `email`, `normalized_email`, `phone`, `normalized_phone`, `job_title`, `consent_email`, `consent_phone`, `version`, `deleted_at` |
| `contact_companies` | Many-to-many Contact <-> Company | `organization_id`, `contact_id`, `company_id`, `relationship_role`, `is_primary`, `UNIQUE(organization_id, contact_id, company_id)` |
| `lead_status_configs` | Configurable per-org lead statuses | `organization_id`, `code`, `label`, `sort_order`, `is_terminal`, `UNIQUE(organization_id, code)` |
| `leads` | Inbound/outbound prospects | `organization_id`, `status`, `source`, `score (0–100)`, `score_factors (JSONB)`, `estimated_value (>= 0)`, `owner_id`, `team_id`, `converted_*_id`, `version`, `deleted_at` |
| `lead_history` | Field-level lead change audit | `organization_id`, `lead_id`, `changed_by`, `field_name`, `old_value`, `new_value`, `reason` |
| `pipelines` | Sales pipelines per org | `organization_id`, `name`, `is_default`, `is_active`, `UNIQUE(organization_id, name)` |
| `pipeline_stages` | Ordered pipeline stages | `pipeline_id`, `name`, `code`, `sort_order`, `default_probability (0–100)`, `stage_type` (`open`, `won`, `lost`), `UNIQUE(pipeline_id, code)`, `UNIQUE(pipeline_id, sort_order)` |
| `opportunities` | Revenue deals | `organization_id`, `pipeline_id`, `stage_id`, `company_id`, `primary_contact_id`, `owner_id`, `team_id`, `amount (>= 0)`, `probability (0–100)`, `status` (`open`, `won`, `lost`), `forecast_category`, `version`, `deleted_at` |
| `opportunity_team_members` | Multi-rep deal collaboration | `organization_id`, `opportunity_id`, `user_id`, `member_role`, `split_percent (0–100)`, `UNIQUE(opportunity_id, user_id)` |
| `opportunity_stage_history` | Stage transition audit trail | `opportunity_id`, `from_stage_id`, `to_stage_id`, `changed_by`, `duration_in_previous_stage_hours` |
| `activities` | Unified activity parent table | `organization_id`, `activity_type` (`task`, `call`, `email`, `meeting`, `followup`, `note`), `subject`, `status`, `priority`, `due_at`, `completed_at`, `assigned_to`, `lead_id`, `contact_id`, `company_id`, `opportunity_id` |
| `tasks` | 1:1 extension for tasks | `activity_id (UNIQUE FK)`, `checklist (JSONB)`, `is_followup` |
| `calls` | 1:1 extension for calls | `activity_id (UNIQUE FK)`, `direction`, `phone_number`, `duration_seconds (>= 0)`, `outcome`, `recording_url` |
| `email_activities` | 1:1 extension for emails | `activity_id (UNIQUE FK)`, `direction`, `from_email`, `to_email`, `cc_emails (JSONB)`, `body_text`, `delivery_status`, `sent_at` |
| `notes` | Entity notes | `organization_id`, `entity_type`, `entity_id`, `author_id`, `content`, `is_pinned` |
| `tags`, `lead_tags`, `contact_tags` | Entity tagging | `UNIQUE(organization_id, name)` on `tags`; composite PKs on join tables |
| `custom_fields`, `custom_field_values` | Extensible entity attributes | `UNIQUE(organization_id, entity_type, field_key)`; `UNIQUE(custom_field_id, entity_id)` |
| `notifications` | User in-app alerts | `organization_id`, `user_id`, `title`, `message`, `category`, `is_read` |
| `audit_logs` | Immutable security & business audit log | `organization_id`, `actor_id`, `actor_role`, `action`, `resource_type`, `resource_id`, `correlation_id`, `changes (JSONB)`, `status` |
| `idempotency_keys` | HTTP write deduplication store | `UNIQUE(organization_id, key, endpoint)`, `response_status`, `response_body (JSONB)`, `expires_at` |

### Migration 002 — Imports, Automation & Integrations (`002_imports_automation_integrations.sql`)

| Table | Purpose | Key Constraints |
|---|---|---|
| `import_jobs` | CSV import batch tracking | `UNIQUE(organization_id, idempotency_key)`, `status` check (`pending`..`failed`) |
| `import_records` | Row-level import outcomes | `import_job_id FK CASCADE`, `status` check (`imported`, `duplicate`, `error`, `skipped`) |
| `duplicate_candidates` | Detected duplicate pairs | `UNIQUE(organization_id, entity_type, primary_entity_id, duplicate_entity_id)`, `confidence_score (0–100)` |
| `automation_rules` | Event-triggered workflow rules | `trigger_type` check (8 types), `max_executions_per_entity >= 1`, `cooldown_seconds >= 0` |
| `automation_executions` | Authoritative execution & recovery log | `UNIQUE(organization_id, rule_id, trigger_event_id)`, `status` check (`queued`..`retrying`) |
| `integrations` | Connected sandbox/live adapters | `UNIQUE(organization_id, provider_type, name)`, `mode` (`sandbox`, `live`) |
| `webhook_events` | Inbound webhook replay protection | `UNIQUE(organization_id, source, external_event_id)`, `signature_valid` |

### Migration 003 — AI, RAG & Agents (`003_ai_rag_agents.sql`)

| Table | Purpose | Key Constraints |
|---|---|---|
| `prompt_versions` | Versioned prompt registry | `UNIQUE(prompt_key, version)` |
| `ai_conversations` | User AI chat sessions | `organization_id`, `user_id`, `context_entity_type/id` |
| `ai_messages` | Grounded AI messages & telemetry | `citations`, `verified_facts`, `recommendations (JSONB)`, `provider`, `model`, `latency_ms`, `feedback_rating` |
| `agent_executions` | Stateful agent run records | `status` (`running`, `awaiting_approval`, `completed`, `failed`, `escalated`, `cancelled`), `max_iterations` |
| `agent_checkpoints` | Per-node state snapshots | `UNIQUE(execution_id, step_number)`, `state_json (JSONB)` |
| `ai_approvals` | Human-in-the-loop write approvals | `UNIQUE(organization_id, idempotency_key)`, `status` (`pending`, `approved`, `rejected`, `executed`, `failed`) |
| `knowledge_documents` | Tenant & role-scoped RAG corpus | `allowed_roles (JSONB)`, `access_scope`, `is_revoked`, `deleted_at` |
| `knowledge_chunks` | Chunked text & JSONB embeddings | `UNIQUE(document_id, chunk_index)`, `embedding (JSONB)` |
| `embedding_metadata` | Indexing model provenance | `embedding_model`, `embedding_version`, `dimensions`, `chunk_count` |
| `ai_evaluation_runs` | Persisted golden eval metrics | `dataset_version`, `prompt_version`, `provider`, `metrics (JSONB)` |

---

## 3. Many-to-Many Relationships

| Relationship | Join Table | Business Semantics |
|---|---|---|
| **Contact <-> Company** | `contact_companies` | A single contact can belong to multiple companies with distinct `relationship_role` values (e.g., `VP Engineering` at Company A, `Board Advisor` at Company B) without overwriting `contacts.job_title`. |
| **Opportunity <-> User** | `opportunity_team_members` | Multiple reps/SEs collaborate on a single opportunity with `member_role` and `split_percent (0–100)`; used directly in `buildVisibilityClause` (`allowOpportunityTeam: true`). |
| **User <-> Team** | `team_memberships` | Users belong to one or more teams (`member`, `lead`, `manager`), combined with `teams.manager_id` in `requireAuth`. |
| **Role <-> Permission** | `role_permissions` | Normalized relational representation of RBAC grants per role. |
| **Lead/Contact <-> Tag** | `lead_tags`, `contact_tags` | Multi-tag classification per lead or contact. |

---

## 4. Tenant Isolation Strategy

- **Mandatory Tenant Foreign Key**: 44 of the 50 tables carry `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE` (the remaining 6 are global catalogs or strict child join tables whose parent carries `organization_id`: `organizations`, `permissions`, `role_permissions`, `password_reset_tokens`, `lead_tags`, `contact_tags`, `prompt_versions`).
- **Application-Layer Enforcement** **[Implemented]**: Every SQL query in `apps/api/src/modules/*` binds `$1 = req.user!.organizationId` derived from the verified JWT.
- **PostgreSQL Row-Level Security (RLS)** **[Planned]**: Not currently enabled in migrations; tenant isolation is enforced via mandatory parameterized `organization_id = $1` predicates and verified by automated cross-tenant security tests (`apps/api/src/__tests__/clientsphere.test.ts`, `security_and_edge_cases.test.ts`, `crm_enhancements.test.ts`).

---

## 5. Indexing & Soft-Delete Strategy

- **Partial Indexes on Active Records** (`WHERE deleted_at IS NULL`): Applied to `companies`, `contacts`, `leads`, `opportunities`, and `knowledge_documents` (plus `AND is_revoked = FALSE`) so soft-deleted records do not bloat operational scans.
- **Tenant-First Composite Indexes**:
  - `idx_users_org_email (organization_id, email)`
  - `idx_leads_org_status`, `idx_leads_org_owner`, `idx_leads_org_email`, `idx_leads_org_score (organization_id, score DESC)`
  - `idx_opportunities_org_pipeline (organization_id, pipeline_id, stage_id)`, `idx_opportunities_org_owner`, `idx_opportunities_org_status`
  - `idx_activities_org_type`, `idx_activities_org_assigned (organization_id, assigned_to, status)`, `idx_activities_org_due`
  - `idx_audit_logs_org_time (organization_id, created_at DESC)`, `idx_audit_logs_resource`
  - `idx_automation_rules_org_trigger`, `idx_automation_exec_org`, `idx_ai_approvals_org_status`, `idx_knowledge_chunks_org`

---

## 6. Migration & Transaction Strategy

- **Migration Runner (`apps/api/src/db/migrate.ts`)** **[Implemented]**: Maintains a `schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ)` table, sorts `database/migrations/*.sql` lexicographically, and applies unapplied migrations sequentially inside transactions on API startup (`server.ts`) and test setup.
- **Dual-Engine Compatibility**: `apps/api/src/db/client.ts` wraps both `pg.Pool` (`PgAdapter`) and `@electric-sql/pglite` (`PGliteAdapter`) behind a unified `DbClient` interface (`query`, `exec`, `transaction`, `close`). Production sets `REQUIRE_POSTGRES=true` so PGlite fallback is refused if Neon PostgreSQL is unreachable.
- **Transactional Boundaries (`db.transaction`)**:
  - Organization registration (`POST /auth/register`)
  - Refresh-token rotation (`POST /auth/refresh`)
  - Lead conversion into Contact + Company + ContactCompany + Opportunity (`POST /leads/:id/convert`)
  - Opportunity update with stage history (`PATCH /opportunities/:id`, `PATCH /opportunities/:id/stage`)
  - Activity creation & update with 1:1 type-specific metadata (`POST /activities`, `PATCH /activities/:id`)
  - Duplicate candidate merge (`POST /imports/duplicates/:id/resolve`)
  - Knowledge document ingestion + chunking + embedding metadata (`ingestKnowledgeDocument`)
