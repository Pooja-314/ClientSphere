# AI & Agentic Architecture

## Provider-Agnostic Design
- Configured via `AI_PROVIDER` (`mock` | `openai_compatible`), `AI_API_BASE_URL`, `AI_MODEL`, and server-only `AI_API_KEY`.
- Works out of the box with the deterministic `mock` provider when no external API key is present.
- `AI_ENABLED=false` disables AI endpoints cleanly (`503 AI_DISABLED`) while keeping all core CRM workflows 100% operational.

## Grounded RAG Pipeline
- Documents are chunked, embedded (`knowledge_chunks`), and tracked in `embedding_metadata`.
- Retrieval enforces `organization_id = $1 AND deleted_at IS NULL AND is_revoked = FALSE` plus role/scope checks (`allowed_roles`, `access_scope`) BEFORE similarity ranking.

## Stateful Agentic Workflow
- Implemented as an explicit state machine (`apps/api/src/ai/agent.ts`, graph in `ai/agents/followup_agent_graph.v1.json`) with nodes: `interpret_request` -> `retrieve_authorized_leads` -> `evaluate_priorities` -> `propose_actions` -> `await_human_approval` -> `execute_approved_actions` -> `complete`.
- Every step writes a checkpoint to `agent_checkpoints`.
- Consequential write tools (`create_followup_task`, `update_lead_status`, `draft_sandbox_email`) are **never** auto-executed; they pause in `ai_approvals` for explicit human approval and execute idempotently with full audit logs.
