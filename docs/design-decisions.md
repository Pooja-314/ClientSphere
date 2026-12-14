# Architectural Design Decisions & Trade-Offs

1. **PostgreSQL SQL Migrations + Dual `pg` / `PGlite` Adapter**: Provides 100% genuine PostgreSQL SQL, foreign keys, check constraints, transactions, and JSONB in both production/Docker (`pg.Pool`) and zero-dependency local dev/CI (`@electric-sql/pglite`), avoiding brittle mocks.
2. **Modular Express Monolith + Separate FastAPI Service**: Keeps transactional CRM ownership in one authoritative service while isolating CPU/data-heavy CSV normalization, scoring, analytics formulas, and RAG chunking in Python FastAPI.
3. **Deterministic Mock AI Provider & Embeddings**: Guarantees reproducible, zero-cost CI evaluation and local demos while preserving a clean `openai_compatible` HTTP boundary for live LLM models.
4. **Explicit State-Machine Agent with DB Checkpoints**: Ensures bounded iterations, crash recovery, and mandatory human-in-the-loop approval before any CRM write mutation.
