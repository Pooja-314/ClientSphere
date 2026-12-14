# FastAPI Lead Processing & Sales Intelligence Service

Located in `services/intelligence/`.

## Endpoints
1. `POST /api/v1/leads/process-csv`: Validates CSV headers/rows, normalizes emails/phones/domains/names, detects in-batch & existing duplicates, computes configurable explainable lead scores, and supports idempotent retries.
2. `POST /api/v1/intelligence/analyze`: Computes reproducible sales intelligence metrics.
3. `POST /api/v1/ai/pipeline/ingest`: Cleans, chunks, and generates deterministic embeddings for RAG knowledge documents with idempotency.
4. `GET /health` & `GET /ready`: Liveness and readiness probes.

## Documented Analytical Formulas
- **Pipeline Conversion Rate**: `advanced_count / entered_count`
- **Weighted Pipeline**: `sum(opportunity.amount * (opportunity.probability / 100))`
- **Sales Velocity (Daily)**: `(qualified_open_opportunities * avg_deal_value * win_rate) / avg_sales_cycle_days`
- **Baseline Forecast**: `actual_closed_revenue + (weighted_pipeline * historical_realization_factor)`
- **Transparency Rule**: Actual closed revenue, weighted open pipeline, and predicted revenue are always returned as distinct fields with an explicit non-guarantee disclaimer.

## Benchmark Results
Running `python services/intelligence/data/benchmark.py` processed 1,000 synthetic CSV lead rows (validation, normalization, deduplication, and explainable scoring) in **82.30 ms (~12,151 rows/sec)**.
