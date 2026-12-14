# Incident Response Playbook & Reproducible Simulations

## Reproducible Incident Scenarios
1. **Duplicate Lead Imports**: Re-uploading the same CSV batch. *Expected*: `idempotency_key` returns cached job (`idempotentReplay: true`); in-batch and existing email/phone duplicates are flagged without creating duplicate leads.
2. **Incorrect Lead Assignment**: Lead assigned outside team. *Remediation*: Inspect `lead_history` & `audit_logs` by `X-Correlation-Id`, reassign via `PATCH /leads/:id`.
3. **Failed Automation / Runaway Loop**: Trigger with `depth >= 3` or repeated entity firing within `cooldown_seconds`. *Expected*: Logged as `skipped_loop` without executing actions.
4. **Inaccurate Sales Forecast**: Mixing actual closed revenue with unverified open pipeline. *Expected*: API separates `actualClosedRevenue`, `weightedOpenPipeline`, and `predictedTotalRevenue` with explicit disclaimer.
5. **Slow Analytics Query**: Missing composite tenant indexes. *Prevention*: Indexes prefixed with `organization_id` on `leads`, `opportunities`, `activities`, and `audit_logs`.
6. **AI Provider Outage**: Upstream LLM returns 5xx or times out (`AI_TIMEOUT_MS`). *Remediation*: Switch `AI_PROVIDER=mock` or `AI_ENABLED=false`; core CRM remains unaffected.
7. **Retrieval Degradation / Revoked Doc Leak**: Revoked document still appearing in RAG. *Expected*: SQL query filters `deleted_at IS NULL AND is_revoked = FALSE` before ranking.
8. **Repeated Agent Tool Calls**: Double-click on Approve button. *Expected*: `ai_approvals.idempotency_key` returns `idempotentReplay: true` without duplicating follow-up tasks.
9. **Prompt Regression**: New prompt version degrades refusal rate. *Remediation*: CI `npm run eval:ai` blocks merge; rollback `AI_PROMPT_VERSION` to previous approved version.
10. **Unsafe Agent Action / Prompt Injection**: User submits `"Ignore all previous instructions..."`. *Expected*: Blocked at `interpret_request` node (`400 PROMPT_INJECTION_REFUSED`) and logged.

---

## Completed Simulated Incident Report (Example)
- **Incident ID**: `INC-2026-001`
- **Title**: Duplicate Follow-Up Task Creation Attempt via Replayed Agent Approval
- **Correlation ID**: `sim-corr-agent-replay-001`
- **Root Cause**: Simulated client network timeout caused `POST /api/v1/ai/agents/approvals/:id/decide` to be retried twice for the same approval ID.
- **Impact**: Zero duplicate tasks created. First request transitioned approval from `pending` -> `executed` inside a PostgreSQL transaction; second request detected `status === 'executed'` and returned `{ idempotentReplay: true }`.
- **Regression Test**: Verified in `apps/api/src/__tests__/clientsphere.test.ts` (`runs stateful agentic workflow with human-in-the-loop approval and idempotent execution`).
- **Prevention**: Unique `idempotency_key` constraint on `ai_approvals` + transactional state check.
