# Troubleshooting Guide

- **PostgreSQL not running locally**: ClientSphere API automatically falls back to embedded PostgreSQL (PGlite) stored in `.pglite/clientsphere` when `DATABASE_URL` is unreachable. To reset local data, stop the API and remove `.pglite/`.
- **Frontend shows 401 / redirects to login**: Ensure `apps/api` is running on port `4000` and `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`.
- **FastAPI import error (`ModuleNotFoundError: No module named 'app'`)**: Run `pytest` from `services/intelligence` (where `pytest.ini` sets `pythonpath = .`) or pass `--app-dir services/intelligence` to `uvicorn`.
- **AI returns 503 `AI_DISABLED`**: Set `AI_ENABLED=true` in `.env`.
