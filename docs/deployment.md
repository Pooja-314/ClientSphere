# Production Deployment & Rollback Guide

## Containerized Stack
- `docker-compose.yml` defines PostgreSQL 16, Redis 7, FastAPI Intelligence, Express API, and Next.js Web on an isolated bridge network (`clientsphere-internal`) with health checks, non-root users, persistent volumes, and memory limits.
- `infra/nginx.conf` provides TLS 1.2/1.3 termination, HSTS, and reverse proxying for `/api/` and `/`.
- `infra/backup-restore.sh` provides compressed `pg_dump` backups and verified `psql` restore commands.

## Prompt & Model Rollback
1. Set `AI_PROMPT_VERSION` to the previous approved version in environment configuration or toggle `is_active` in `prompt_versions`.
2. In case of upstream LLM outage or cost spike, set `AI_PROVIDER=mock` or `AI_ENABLED=false` to preserve 100% of core CRM functionality.

## Manual Steps Requiring External Credentials
- Provisioning a cloud VM / managed container host, DNS A/AAAA records, Let's Encrypt TLS certificates, production `JWT_*` secrets, and optional `AI_API_KEY` / SMTP / Twilio credentials.
