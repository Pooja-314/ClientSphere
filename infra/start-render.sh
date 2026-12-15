#!/usr/bin/env bash
set -euo pipefail

# Consolidated Render Free Entrypoint (512 MB RAM budget)
# Runs FastAPI Intelligence on internal 127.0.0.1:8000 and Express API on Render $PORT

export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=256}"
export INTELLIGENCE_SERVICE_URL="http://127.0.0.1:8000"

echo "[render-start] Starting FastAPI Intelligence Service on 127.0.0.1:8000 (1 worker)..."
/opt/venv/bin/uvicorn app.main:app \
  --app-dir /app/intelligence \
  --host 127.0.0.1 \
  --port 8000 \
  --workers 1 \
  --log-level warning &
PY_PID=$!

# Graceful shutdown handler
shutdown() {
  echo "[render-start] Received shutdown signal; stopping Express and FastAPI..."
  kill -TERM "${NODE_PID:-0}" 2>/dev/null || true
  kill -TERM "${PY_PID:-0}" 2>/dev/null || true
  wait "${NODE_PID:-0}" 2>/dev/null || true
  wait "${PY_PID:-0}" 2>/dev/null || true
  exit 0
}
trap shutdown SIGTERM SIGINT

# Wait briefly for FastAPI readiness (non-fatal so Express still boots if slow)
for i in $(seq 1 15); do
  if /opt/venv/bin/python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)" 2>/dev/null; then
    echo "[render-start] FastAPI Intelligence is healthy on 127.0.0.1:8000"
    break
  fi
  sleep 1
done

echo "[render-start] Starting Express API on 0.0.0.0:${PORT:-4000}..."
node /app/api/dist/server.js &
NODE_PID=$!

# Exit if either critical process dies
wait -n "$NODE_PID" "$PY_PID"
EXIT_CODE=$?
echo "[render-start] A child process exited with code ${EXIT_CODE}; shutting down."
shutdown
