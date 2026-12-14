# System Architecture Diagram

```mermaid
flowchart LR
  User["Enterprise Users (5 Roles)"] --> Web["Next.js 15 Frontend (Port 3000)"]
  Web -->|JWT + REST| API["Express TypeScript API (Port 4000)"]
  API --> PG["PostgreSQL 16 (Multi-Tenant System of Record)"]
  API --> Redis["Redis 7 / BullMQ (Jobs & Delayed Actions)"]
  API -->|Internal HTTP| FastAPI["Python FastAPI Intelligence Service (Port 8000)"]
  API --> AI["Provider-Agnostic AI Layer (Mock / OpenAI-Compatible)"]
  Ext["External Webhooks & Lead Capture"] -->|HMAC / Token| API
```
