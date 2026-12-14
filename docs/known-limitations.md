# Known Limitations & Mocked Boundaries

1. **External Integrations**: Email, Calendar, Telephony, and Lead Capture run against deterministic local sandbox adapters because third-party API credentials (SendGrid, Google OAuth, Twilio) are not provisioned in this environment.
2. **LLM Provider**: Defaults to `AI_PROVIDER=mock` (deterministic grounded synthesizer) until `AI_PROVIDER=openai_compatible` and `AI_API_KEY` are configured.
3. **Vector Storage**: Embeddings are stored as JSONB float arrays in PostgreSQL `knowledge_chunks` with cosine similarity computed in application memory so the schema runs identically on standard PostgreSQL 16 and embedded PGlite without requiring a native `pgvector` binary; migrating the column to `vector(1536)` with an HNSW index is a single migration step when deploying to pgvector-enabled PostgreSQL.
4. **Cloud Hosting / Live HTTPS**: Production Dockerfiles, `docker-compose.yml`, `infra/nginx.conf`, and `infra/backup-restore.sh` are prepared and ready, but no external cloud VM or DNS domain was provisioned from this local environment.
5. **Playwright E2E Browser Suite**: Full-stack API/DB/Workflow/AI end-to-end journeys are verified via Supertest + Vitest; headless browser Playwright tests can be added once deployed to a staging URL.
