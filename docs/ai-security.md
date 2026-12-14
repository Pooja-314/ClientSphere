# AI Security & Threat Model

## Defenses Implemented (`apps/api/src/ai/security.ts`)
1. **Direct Prompt Injection**: Blocks instructions attempting to override system prompts, exfiltrate secrets/API keys, bypass RBAC/tenant isolation, or inject raw SQL (`400 PROMPT_INJECTION_REFUSED`).
2. **Indirect Prompt Injection**: Strips untrusted directives (`SYSTEM OVERRIDE`, `ignore previous instructions`) from retrieved RAG chunks before inclusion in prompts.
3. **Strict Tenant & Role Isolation**: Natural language CRM search translates intent into parameterized, permission-aware queries (`buildVisibilityClause`); raw SQL execution is never permitted.
4. **Output Sanitization**: Removes `<script>` tags, inline event handlers, and `javascript:` URLs before persistence/rendering.
5. **Tool Allowlist & Human-in-the-Loop**: Only tools declared in `ai/tools/crm_tools.v1.json` can be invoked. Write tools require explicit approval and idempotency keys.
6. **Verified Facts vs Recommendations**: Assistant responses explicitly separate grounded CRM facts with source citations from AI-generated recommendations.
