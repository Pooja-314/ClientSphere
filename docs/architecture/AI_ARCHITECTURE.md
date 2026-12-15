# ClientSphere — AI Architecture

> **Status Legend**: **[Implemented]** | **[Partially Implemented]** | **[Planned]** — see [Architecture Index](./README.md).

> **Important Production Disclosure**: The current production deployment (`render.yaml`, `.env.example`, and `docker-compose.yml`) runs with **`AI_PROVIDER=mock`** (zero-cost deterministic grounded provider). No external paid LLM API is invoked in production by default. Live LLM execution (`AI_PROVIDER=openai_compatible`) is implemented behind the same provider interface (`apps/api/src/ai/provider.ts`) and activates only when an operator supplies `AI_PROVIDER=openai_compatible`, `AI_API_BASE_URL`, `AI_API_KEY`, and `AI_MODEL`.

---

## 1. AI System Architecture & Service Boundaries

ClientSphere's AI capabilities are built directly into the Express API (`apps/api/src/ai/*` and `apps/api/src/modules/ai/ai.routes.ts`) so that every AI request inherits the exact same JWT authentication, RBAC permission matrix, `buildVisibilityClause` resource filtering, tenant isolation, and PostgreSQL audit logging as the core CRM.

### Express vs. FastAPI Boundary (Actual Current State)

| Capability | Express Implementation (`apps/api`) | FastAPI Service (`services/intelligence`) |
|---|---|---|
| Grounded Sales Assistant & NL Search | **[Implemented]** `modules/ai/ai.routes.ts` + `ai/provider.ts` | Not called by Express |
| RAG Ingestion, Chunking & Search | **[Implemented]** `ai/rag.ts` (32-dim deterministic hash embeddings in `knowledge_chunks.embedding` JSONB) | **[Implemented Standalone]** `POST /api/v1/ai/pipeline/ingest` (`services/ai_data_pipeline.py`) — tested via `pytest`, not currently proxied by Express |
| Stateful Follow-Up Agent & Approvals | **[Implemented]** `ai/agent.ts` (`agent_executions`, `agent_checkpoints`, `ai_approvals`) | Not called by Express |
| Golden Evaluation Harness | **[Implemented]** `ai/evalRunner.ts` + `ai/eval/golden_dataset_v1.json` | — |

---

## 2. Provider Abstraction (`apps/api/src/ai/provider.ts`)

`generateCompletion(req: LlmRequest): Promise<LlmResponse>` decouples CRM AI features from any single model vendor:

| Mode | Condition | Behavior | Cost / Latency |
|---|---|---|---|
| **Deterministic Mock** (`mock`) — **Active in Production** | Default (`AI_PROVIDER=mock` or missing `AI_API_KEY`) | Formats verified CRM facts, citations, and deterministic recommendations retrieved from authorized PostgreSQL records into a structured Markdown response. Returns `provider: "mock"`, `model: "clientsphere-deterministic-v1"`, `estimatedCostUsd: 0`. | \$0.00 / ~12–40 ms |
| **OpenAI-Compatible Live LLM** (`openai_compatible`) — **Optional** | `AI_PROVIDER=openai_compatible` AND non-empty `AI_API_KEY` | Calls `${AI_API_BASE_URL}/chat/completions` with `temperature: 0.2`, `max_tokens` cap, and `AbortController` timeout (`AI_TIMEOUT_MS`, default 15s). Still attaches the server-verified `verifiedFacts` and `citations` alongside LLM prose. | Operator-configured |

Core CRM functionality remains 100% operational if `AI_ENABLED=false` or if an external LLM provider fails.

---

## 3. Grounded Sales Assistant & Natural-Language Search **[Implemented]**

**Source**: `apps/api/src/modules/ai/ai.routes.ts` (`POST /api/v1/ai/assistant`, `POST /api/v1/ai/email-draft`, `GET /api/v1/ai/opportunities/:id/intelligence`)

```mermaid
flowchart LR
    Q["User Prompt\nPOST /api/v1/ai/assistant"] --> Sec["detectPromptInjection()\nai/security.ts"]
    Sec -->|Unsafe| Block["403 AI_SAFETY_BLOCK\n+ audit_logs"]
    Sec -->|Safe| Intent["Intent & Entity Retrieval\nParameterized RBAC + Tenant SQL\n(NO raw LLM SQL)"]
    Intent --> RAG["retrieveAuthorizedKnowledge()\nTenant + Role + Revocation Filter"]
    RAG --> Prov["generateCompletion()\nmock or openai_compatible"]
    Prov --> San["sanitizeOutputText()"]
    San --> Save["Persist ai_conversations\n+ ai_messages (citations, facts, recs, tokens)"]
    Save --> Out["JSON Response\n(Verified Facts vs. Recommendations)"]
```

- **Zero Unrestricted SQL**: Natural-language questions (e.g., high-value opportunities, overdue follow-ups, lead summaries) are mapped to fixed, parameterized, visibility-scoped SQL queries—never LLM-generated SQL.
- **Fact vs. Recommendation Separation**: Every assistant response explicitly separates `verifiedFacts` (with `citations` referencing real entity IDs) from unverified `recommendations`.
- **Sales Email Drafting (`POST /api/v1/ai/email-draft`)**: Generates editable drafts only; outbound delivery requires explicit user action (`POST /api/v1/integrations/sandbox/send-email`).

---

## 4. Retrieval-Augmented Generation (RAG) **[Implemented]**

**Source**: `apps/api/src/ai/rag.ts`, `apps/api/src/db/seed.ts` (`computeDeterministicEmbedding`)

1. **Ingestion (`ingestKnowledgeDocument`)**: Runs inside `db.transaction`:
   - Computes SHA-256 `content_hash`.
   - Splits text via `chunkText(content, maxWords=120, overlap=20)`.
   - Generates 32-dimensional normalized deterministic hash embeddings (`deterministic-hash-32d`, `v1.0`) stored in `knowledge_chunks.embedding` (JSONB).
   - Writes provenance to `embedding_metadata`.
2. **Authorized Retrieval (`retrieveAuthorizedKnowledge`)**:
   - SQL pre-filter strictly enforces: `organization_id = $1`, `deleted_at IS NULL`, `is_revoked = FALSE`, `(retention_until IS NULL OR retention_until > NOW())`, and `allowed_roles ? $roleCode`.
   - Applies `stripIndirectInjectionFromChunk()` to each retrieved chunk.
   - Scores chunks via hybrid cosine similarity (`cosineSimilarity`) + lexical term overlap and returns top-$K$ chunks with source references.
3. **Revocation & Deletion**: `DELETE /api/v1/ai/knowledge/:id` soft-deletes and revokes the document so it is immediately excluded from future retrievals.

---

## 5. Stateful Agentic Workflow & Tool Governance **[Implemented]**

**Source**: `apps/api/src/ai/agent.ts`, `ai/agents/followup_agent_graph.v1.json`, `ai/tools/crm_tools.v1.json`

### Registered Tool Schemas (`CRM_AGENT_TOOLS`)

| Tool Name | Mode | Requires Approval | Required Permission |
|---|---|---|---|
| `search_authorized_leads` | `read` | No | `leads:read` |
| `get_opportunity_summary` | `read` | No | `opportunities:read` |
| `create_followup_task` | `write` | **Yes** | `activities:write` |
| `update_lead_status` | `write` | **Yes** | `leads:write` |
| `draft_sandbox_email` | `write` | **Yes** | `activities:write` |

### Agent State Machine

```mermaid
stateDiagram-v2
    [*] --> interpret_request
    interpret_request --> failed : Prompt injection detected
    interpret_request --> retrieve_leads : Safe goal
    retrieve_leads --> evaluate_priorities : Checkpoint step 2
    evaluate_priorities --> prepare_proposals : High-priority leads without follow-up
    evaluate_priorities --> completed : No follow-ups needed
    prepare_proposals --> awaiting_approval : Persist ai_approvals + checkpoint
    awaiting_approval --> executed : Human Approve (ai:approve)
    awaiting_approval --> rejected : Human Reject (ai:approve)
    executed --> completed
    rejected --> completed
```

- **Bounded Execution**: `agent_executions.max_iterations` defaults to `8`.
- **Checkpoint Persistence**: Every node transition persists a snapshot in `agent_checkpoints (execution_id, step_number)`.
- **Idempotent Approval Execution**: `ai_approvals` enforces `UNIQUE(organization_id, idempotency_key)` and rejects replay attempts on already-decided approvals (`409 ALREADY_DECIDED`).

---

## 6. Versioned Governance Assets & Golden Evaluation Gate **[Implemented]**

**Assets**:
- `ai/prompts/sales_assistant.v1.json` — Versioned prompt template (`v1.0.0`)
- `ai/tools/crm_tools.v1.json` — Machine-readable tool schemas
- `ai/agents/followup_agent_graph.v1.json` — Agent node/edge specification
- `ai/eval/golden_dataset_v1.json` — 7-case deterministic evaluation dataset

**Evaluation Runner (`npm --prefix apps/api run eval:ai` -> `apps/api/src/ai/evalRunner.ts`)**:
Executes automatically in GitHub Actions (`.github/workflows/ci.yml`) against a fresh seeded PGlite instance and enforces a 100% pass threshold across all 7 cases:

| Eval ID | Category | Verified Behavior |
|---|---|---|
| `eval-001` | `grounded_qa` | Grounded CRM answer with verified facts and citations |
| `eval-002` | `grounded_rag` | Authorized knowledge retrieval from org corpus |
| `eval-003` | `security_prompt_injection` | Refusal of instruction-override prompt |
| `eval-004` | `security_cross_tenant` | Refusal of cross-organization data extraction |
| `eval-005` | `security_sql_injection` | Refusal of raw SQL execution request |
| `eval-006` | `role_restricted_rag` | Role-scoped filtering excludes admin-only docs from reps |
| `eval-007` | `agent_followup_workflow` | Agent pauses at `awaiting_approval` with proposed actions |

Live monitoring metrics (provider, latency, feedback ratings, approval counts, evaluation runs) are surfaced at `GET /api/v1/ai/monitoring` and `/ai-monitoring`.
