-- =============================================================================
-- Migration 002: Imports, Deduplication, Workflow Automation & Integrations
-- =============================================================================

-- 1. Import Jobs & Records
CREATE TABLE IF NOT EXISTS import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  entity_type VARCHAR(30) NOT NULL DEFAULT 'lead' CHECK (entity_type IN ('lead', 'contact', 'company')),
  file_name VARCHAR(255) NOT NULL,
  file_hash VARCHAR(128),
  column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'validating', 'processing', 'completed', 'completed_with_errors', 'failed')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  processed_rows INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  error_rows INTEGER NOT NULL DEFAULT 0,
  validation_report JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key VARCHAR(160),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_org ON import_jobs(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS import_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  import_job_id UUID NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  raw_data JSONB NOT NULL,
  normalized_data JSONB,
  status VARCHAR(30) NOT NULL CHECK (status IN ('imported', 'duplicate', 'error', 'skipped')),
  error_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_entity_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_import_records_job ON import_records(import_job_id, row_number);

-- 2. Duplicate Candidates
CREATE TABLE IF NOT EXISTS duplicate_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_type VARCHAR(30) NOT NULL CHECK (entity_type IN ('lead', 'contact', 'company')),
  primary_entity_id UUID NOT NULL,
  duplicate_entity_id UUID NOT NULL,
  match_strategy VARCHAR(60) NOT NULL,
  confidence_score NUMERIC(5, 2) NOT NULL CHECK (confidence_score >= 0 AND confidence_score <= 100),
  matched_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'merged', 'dismissed')),
  resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, entity_type, primary_entity_id, duplicate_entity_id)
);

CREATE INDEX IF NOT EXISTS idx_duplicates_org_status ON duplicate_candidates(organization_id, status);

-- 3. Workflow Automation Engine
CREATE TABLE IF NOT EXISTS automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  description TEXT,
  trigger_type VARCHAR(60) NOT NULL CHECK (trigger_type IN (
    'lead_created', 'lead_status_changed', 'opportunity_created',
    'opportunity_stage_changed', 'task_overdue', 'followup_due',
    'contact_updated', 'scheduled'
  )),
  conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_template BOOLEAN NOT NULL DEFAULT FALSE,
  max_executions_per_entity INTEGER NOT NULL DEFAULT 10 CHECK (max_executions_per_entity >= 1),
  cooldown_seconds INTEGER NOT NULL DEFAULT 60 CHECK (cooldown_seconds >= 0),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_rules_org_trigger ON automation_rules(organization_id, trigger_type, is_active);

CREATE TABLE IF NOT EXISTS automation_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  rule_id UUID NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
  trigger_event_id VARCHAR(160) NOT NULL,
  entity_type VARCHAR(40),
  entity_id UUID,
  status VARCHAR(30) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'skipped_loop', 'retrying')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  depth INTEGER NOT NULL DEFAULT 0,
  execution_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_message TEXT,
  scheduled_for TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, rule_id, trigger_event_id)
);

CREATE INDEX IF NOT EXISTS idx_automation_exec_org ON automation_executions(organization_id, created_at DESC);

-- 4. External Integrations & Webhooks
CREATE TABLE IF NOT EXISTS integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider_type VARCHAR(40) NOT NULL CHECK (provider_type IN ('email', 'calendar', 'telephony', 'lead_capture', 'webhook')),
  name VARCHAR(120) NOT NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'live')),
  status VARCHAR(30) NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected', 'degraded', 'error')),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  failure_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, provider_type, name)
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  integration_id UUID REFERENCES integrations(id) ON DELETE SET NULL,
  external_event_id VARCHAR(160) NOT NULL,
  source VARCHAR(60) NOT NULL,
  event_type VARCHAR(80) NOT NULL,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  payload JSONB NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'failed', 'ignored')),
  error_message TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, source, external_event_id)
);
