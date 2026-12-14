# ClientSphere — 15 Mandatory Assessments Coverage Matrix

| # | Assessment | Core & AI Extension Implemented | Key Files |
| --- | --- | --- | --- |
| 01 | CRM Frontend + AI UX | 30 Next.js App Router screens, Kanban drag-and-drop, Recharts dashboards, dark/light mode, grounded AI Assistant UI with citations & approvals | `apps/web/src/app/**`, `apps/web/src/components/**` |
| 02 | CRM Backend APIs + LLM API | Versioned Express `/api/v1` CRUD & workflow APIs, Zod validation, correlation IDs, provider-agnostic LLM boundary | `apps/api/src/modules/**`, `apps/api/src/ai/provider.ts` |
| 03 | CRM Relational Model + RAG Data | 3 PostgreSQL migrations (~40 tables), M:N `contact_companies`, `opportunity_team_members`, optimistic locks, transactions, tenant/role RAG tables | `database/migrations/*.sql`, `apps/api/src/ai/rag.ts` |
| 04 | CRM Access Control + AI Security | JWT + refresh rotation/reuse detection, 5-role RBAC, team visibility, strict `organization_id` isolation, prompt injection & RAG role isolation | `apps/api/src/middleware/auth.ts`, `apps/api/src/ai/security.ts` |
| 05 | Python Lead Processing + AI Pipeline | FastAPI CSV ingestion, normalization, deduplication, explainable scoring, idempotent retries, benchmark (12k rows/sec), RAG chunk/embed pipeline | `services/intelligence/app/services/lead_processor.py`, `ai_data_pipeline.py` |
| 06 | FastAPI Sales Intelligence | Pipeline conversion, sales velocity, weighted pipeline, baseline forecast (actual vs predicted), opportunity win probability, health/readiness | `services/intelligence/app/services/sales_intelligence.py`, `app/main.py` |
| 07 | Workflow Automation + Stateful Agent | Triggers/conditions/actions, retries, loop prevention, 3 templates + stateful follow-up agent with checkpoints & human approval | `apps/api/src/modules/automations/**`, `apps/api/src/ai/agent.ts` |
| 08 | External Integrations + MCP Tools | Email/Calendar/Telephony/Lead-capture sandboxes, HMAC webhook verification, idempotency, consent checks, MCP-compatible tool schemas | `apps/api/src/modules/integrations/**`, `ai/tools/crm_tools.v1.json` |
| 09 | Docker CRM Stack + AI Runtime | Non-root Dockerfiles for Web/API/Intelligence, `docker-compose.yml` with Postgres, Redis, health checks, resource limits, `.env.example` | `docker-compose.yml`, `**/Dockerfile`, `.env.example` |
| 10 | Git Collaboration + Versioned Prompts | `.gitignore`, `CODEOWNERS`, PR template, versioned prompts (`ai/prompts/`), tool schemas (`ai/tools/`), agent graph (`ai/agents/`) | `.github/**`, `ai/**` |
| 11 | CRM CI/CD + AI Quality Gates | GitHub Actions workflow running typecheck, API/DB/Security tests, Frontend tests, FastAPI pytest, deterministic AI eval gate, Docker build | `.github/workflows/ci.yml` |
| 12 | CRM Test Strategy + AI Eval Harness | 16 API/DB/Security/Capstone tests, 5 FastAPI tests, 4 Frontend tests, 7-case golden AI evaluation harness + human review rubric | `apps/api/src/__tests__/**`, `services/intelligence/tests/**`, `ai/eval/**` |
| 13 | CRM API Docs + AI/Tool Docs | OpenAPI 3.1 Swagger UI (`/api/docs`), FastAPI `/docs`, Postman collection, tool JSON schemas, Mermaid sequence/ER/architecture diagrams | `apps/api/src/openapi/spec.ts`, `postman/**`, `diagrams/**` |
| 14 | Production Deployment + AI Ops | Nginx TLS reverse proxy, backup/restore script, feature flag degradation (`AI_ENABLED`), latency/cost monitoring screen | `infra/**`, `docs/deployment.md`, `apps/web/src/app/ai-monitoring/page.tsx` |
| 15 | Incident Simulation + Agentic RCA | 10 reproducible incident scenarios, completed simulated RCA report, regression tests for duplicate imports, loops, and approval replay | `docs/incident-response.md`, `apps/api/src/__tests__/clientsphere.test.ts` |
