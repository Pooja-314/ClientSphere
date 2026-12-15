# ADR-004: Deterministic Mock AI Provider Default & JSONB RAG Embeddings

- **Status**: Accepted
- **Provenance**: Retrospective Architectural Rationale

## Context

ClientSphere integrates an AI Sales Assistant, RAG Knowledge Search, and a stateful Follow-Up Agent with human-in-the-loop approvals. The platform must run reliably in CI, local development, and zero-cost cloud production without requiring paid LLM API keys or native database extensions unavailable in embedded PGlite.

## Problem

Hard-wiring OpenAI/Anthropic APIs would incur recurring token costs, cause CI flakiness, and break deployments lacking external API keys. Similarly, requiring the `pgvector` C extension in core migrations would break `@electric-sql/pglite` local/CI execution.

## Decision

1. Implement a provider abstraction (`apps/api/src/ai/provider.ts`) supporting `AI_PROVIDER=mock` (default in production `render.yaml` and CI) and optional `AI_PROVIDER=openai_compatible` when external credentials are supplied.
2. Store 32-dimensional deterministic embeddings (`deterministic-hash-32d`) as `JSONB` arrays in `knowledge_chunks.embedding` and perform tenant/role-pre-filtered hybrid cosine + lexical ranking in `apps/api/src/ai/rag.ts`.

## Alternatives Considered

1. **Mandatory External LLM API**: Rejected due to cost, credential management, and non-deterministic CI failures.
2. **`pgvector` Native Column Type**: Rejected for Phase 1–3 because PGlite test runs and minimal PostgreSQL setups would fail without extension installation.

## Reasons for Selection

- Guarantees ₹0/month operation and 100% deterministic CI golden evaluation (`7/7` cases in `npm --prefix apps/api run eval:ai`).
- Grounds all answers in verified, RBAC-filtered PostgreSQL records with explicit separation between `verifiedFacts` and `recommendations`.
- Allows seamless opt-in to any OpenAI-compatible model via environment variables alone.

## Advantages

- Zero external vendor lock-in and zero surprise AI spend.
- Identical SQL schema across Neon PostgreSQL 16, Docker PostgreSQL 16, and PGlite.
- Core CRM never degrades if an external LLM is unavailable.

## Disadvantages

- In `mock` mode, responses are structured grounded summaries rather than conversational LLM prose.
- In-process JSONB cosine scoring scales linearly per tenant rather than logarithmically via HNSW indexes.

## Consequences

- Documentation and UI explicitly disclose `provider: "mock"` when running in deterministic mode.
- Migrating `knowledge_chunks.embedding` to `pgvector` + real embedding models is isolated to `apps/api/src/ai/rag.ts` and a future migration.
