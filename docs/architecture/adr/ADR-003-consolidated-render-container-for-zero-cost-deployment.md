# ADR-003: Consolidated Express + FastAPI Render Container for Zero-Cost Cloud Deployment

- **Status**: Accepted
- **Provenance**: Recorded Deployment Decision

## Context

ClientSphere needed a publicly accessible cloud deployment with a strict infrastructure budget of ₹0/month, using Vercel Hobby for the Next.js frontend, Neon Free for PostgreSQL 16, Render Free Key Value (Singapore) for Valkey 8, and Render Free for the backend.

## Problem

Render Free provides 750 free instance-hours/month across a user's workspace and caps each web service at 512 MB RAM. Running Express (`apps/api`) and FastAPI (`services/intelligence`) as two separate Render web services would consume ~1,440 instance-hours/month, exhausting the free tier mid-month.

## Decision

Consolidate Express API and FastAPI Intelligence into a single multi-stage Docker image (`Dockerfile.render`) managed by `infra/start-render.sh` and deployed via `render.yaml` (`plan: free`, `region: singapore`). FastAPI binds strictly to internal `127.0.0.1:8000` (`--workers 1`), Express listens on Render's `$PORT` with `NODE_OPTIONS=--max-old-space-size=256`, and both run as non-root `appuser` (UID 1001).

## Alternatives Considered

1. **Two Separate Render Free Web Services**: Rejected because 2 × 720 hrs/month exceeds Render's 750 free hours/month limit.
2. **Deploying FastAPI on a Separate Free Cloud Provider**: Rejected due to cross-cloud latency, cold-start desynchronization, and extra secret/network management.
3. **Dropping FastAPI from Cloud Deployment**: Rejected to preserve the full multi-service architecture in production.

## Reasons for Selection

- Fits comfortably within Render Free's 512 MB RAM budget (~150–230 MB combined RSS) and 750 instance-hours/month limit.
- Aligns the web service region (`singapore`) with the Render Key Value (Valkey 8) instance for low-latency private networking.
- Preserves the separate 5-container `docker-compose.yml` topology for local development.

## Advantages

- Guaranteed ₹0/month hosting with zero billing risk.
- FastAPI is never exposed directly to the public internet (loopback only).
- Graceful `SIGTERM`/`SIGINT` shutdown handled centrally in `infra/start-render.sh`.

## Disadvantages

- Shared container lifecycle: if either Express or FastAPI crashes, `wait -n` terminates the container and Render restarts both.
- Render Free cold starts (~30–60s after 15 minutes of inactivity).

## Consequences

- When scaling to paid tiers, `apps/api/Dockerfile` and `services/intelligence/Dockerfile` already exist to split the services back into independent deployments with zero code changes.
