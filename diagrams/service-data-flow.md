# Service Data Flow Diagram

```mermaid
sequenceDiagram
  participant UI as Next.js UI
  participant API as Express API
  participant DB as PostgreSQL
  participant PY as FastAPI Intelligence
  participant AI as AI Provider / RAG

  UI->>API: POST /api/v1/leads (JWT Bearer)
  API->>API: Verify JWT + RBAC + Derive organization_id
  API->>DB: INSERT leads + audit_logs
  API->>DB: Evaluate automation_rules & log automation_executions
  API-->>UI: 201 Created + X-Correlation-Id

  UI->>API: POST /api/v1/ai/assistant
  API->>API: Prompt Injection Guard
  API->>DB: Parameterized authorized CRM & RAG query
  API->>AI: Generate grounded completion
  API-->>UI: Verified Facts + Recommendations + Citations
```
