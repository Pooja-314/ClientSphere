-- =============================================================================
-- Migration 003: AI Assistant, Versioned Prompts, RAG, Agents & Evaluations
-- =============================================================================

-- 1. Versioned Prompts
CREATE TABLE IF NOT EXISTS prompt_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_key VARCHAR(100) NOT NULL,
  version VARCHAR(40) NOT NULL,
  owner VARCHAR(120) NOT NULL,
  system_template TEXT NOT NULL,
  user_template TEXT NOT NULL,
  model_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  change_rationale TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (prompt_key, version)
);

-- 2. AI Conversations & Messages
CREATE TABLE IF NOT EXISTS ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL DEFAULT 'New AI Session',
  context_entity_type VARCHAR(40),
  context_entity_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
  content TEXT NOT NULL,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  verified_facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommendations JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider VARCHAR(40),
  model VARCHAR(80),
  prompt_version VARCHAR(40),
  latency_ms INTEGER,
  prompt_tokens INTEGER DEFAULT 0,
  completion_tokens INTEGER DEFAULT 0,
  estimated_cost_usd NUMERIC(10, 6) DEFAULT 0,
  correlation_id VARCHAR(100),
  feedback_rating VARCHAR(20) CHECK (feedback_rating IS NULL OR feedback_rating IN ('helpful', 'inaccurate', 'unsafe')),
  feedback_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv ON ai_messages(conversation_id, created_at ASC);

-- 3. Stateful Agent Executions, Checkpoints & Human Approvals
CREATE TABLE IF NOT EXISTS agent_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workflow_name VARCHAR(100) NOT NULL,
  goal TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'running' CHECK (status IN (
    'running', 'awaiting_approval', 'completed', 'failed', 'escalated', 'cancelled'
  )),
  current_node VARCHAR(80) NOT NULL,
  iteration_count INTEGER NOT NULL DEFAULT 0,
  max_iterations INTEGER NOT NULL DEFAULT 8,
  state_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  final_summary TEXT,
  correlation_id VARCHAR(100),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_exec_org ON agent_executions(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_checkpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  execution_id UUID NOT NULL REFERENCES agent_executions(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL,
  node_name VARCHAR(80) NOT NULL,
  state_json JSONB NOT NULL,
  tool_called VARCHAR(100),
  tool_result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (execution_id, step_number)
);

CREATE TABLE IF NOT EXISTS ai_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  execution_id UUID NOT NULL REFERENCES agent_executions(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action_type VARCHAR(80) NOT NULL,
  tool_name VARCHAR(100) NOT NULL,
  proposed_payload JSONB NOT NULL,
  idempotency_key VARCHAR(160) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed')),
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  execution_result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_approvals_org_status ON ai_approvals(organization_id, status);

-- 4. RAG Knowledge Base (Tenant & Role-Aware, Revocation-Safe)
CREATE TABLE IF NOT EXISTS knowledge_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  source_type VARCHAR(40) NOT NULL CHECK (source_type IN ('playbook', 'case_study', 'product_doc', 'crm_record', 'policy')),
  source_ref VARCHAR(200),
  content TEXT NOT NULL,
  content_hash VARCHAR(128) NOT NULL,
  allowed_roles JSONB NOT NULL DEFAULT '["sales_rep","sales_manager","marketing_user","support_user","crm_admin"]'::jsonb,
  access_scope VARCHAR(30) NOT NULL DEFAULT 'organization' CHECK (access_scope IN ('organization', 'team', 'admin_only')),
  retention_until TIMESTAMPTZ,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_docs_org ON knowledge_documents(organization_id) WHERE deleted_at IS NULL AND is_revoked = FALSE;

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  chunk_text TEXT NOT NULL,
  token_count INTEGER NOT NULL DEFAULT 0,
  embedding JSONB NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_org ON knowledge_chunks(organization_id, document_id);

CREATE TABLE IF NOT EXISTS embedding_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  embedding_model VARCHAR(100) NOT NULL,
  embedding_version VARCHAR(40) NOT NULL,
  dimensions INTEGER NOT NULL,
  chunk_count INTEGER NOT NULL,
  indexed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. AI Evaluation Runs
CREATE TABLE IF NOT EXISTS ai_evaluation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  dataset_version VARCHAR(40) NOT NULL,
  prompt_version VARCHAR(40) NOT NULL,
  provider VARCHAR(40) NOT NULL,
  total_cases INTEGER NOT NULL,
  passed_cases INTEGER NOT NULL,
  metrics JSONB NOT NULL,
  details JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
