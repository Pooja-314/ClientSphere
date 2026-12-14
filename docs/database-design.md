# Database Design & Relational Architecture

## Schema Overview
Migrations live in `database/migrations/`:
1. `001_core_crm.sql`: Organizations, Roles, Permissions, Users, Refresh/Reset Tokens, Teams, TeamMemberships, Companies, Contacts, ContactCompanies (many-to-many), Leads, LeadStatusConfigs, LeadHistory, Pipelines, PipelineStages, Opportunities, OpportunityTeamMembers, OpportunityStageHistory, Activities, Tasks, Calls, EmailActivities, Notes, Tags, CustomFields, Notifications, AuditLogs, IdempotencyKeys.
2. `002_imports_automation_integrations.sql`: ImportJobs, ImportRecords, DuplicateCandidates, AutomationRules, AutomationExecutions, Integrations, WebhookEvents.
3. `003_ai_rag_agents.sql`: PromptVersions, AIConversations, AIMessages, AgentExecutions, AgentCheckpoints, AIApprovals, KnowledgeDocuments, KnowledgeChunks, EmbeddingMetadata, AIEvaluationRuns.

## Integrity & Concurrency Controls
- **Tenant Isolation**: Every tenant-owned table includes `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE` and composite indexes prefixed by `organization_id`.
- **Many-to-Many Relationships**: `contact_companies` enforces `UNIQUE (organization_id, contact_id, company_id)` with `relationship_role` and `is_primary`. `opportunity_team_members` enforces `UNIQUE (opportunity_id, user_id)` with `split_percent` check constraints (`0..100`).
- **Optimistic Concurrency**: Core mutable tables (`leads`, `contacts`, `companies`, `opportunities`) maintain an integer `version` column checked on updates (`409 OPTIMISTIC_LOCK_CONFLICT`).
- **Transactional Boundaries**: Lead conversion (`POST /api/v1/leads/:id/convert`), stage transitions (`PATCH /api/v1/opportunities/:id/stage`), duplicate merges, and AI agent approval executions run inside explicit PostgreSQL transactions.
- **Idempotency**: `idempotency_keys`, `import_jobs.idempotency_key`, `webhook_events (organization_id, source, external_event_id)`, and `ai_approvals.idempotency_key` prevent duplicate mutations on retries.

See `diagrams/database-er.md`.
