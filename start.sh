#!/usr/bin/env bash
# Start both backend and frontend dev servers.
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "=== Red Team UI — Start Script ==="
echo ""

# ── Backend ──────────────────────────────────────────────────────────────────
BACKEND="$SCRIPT_DIR/backend"

if [ ! -d "$BACKEND/.venv" ]; then
  echo "[backend] Creating virtualenv…"
  python3 -m venv "$BACKEND/.venv"
  echo "[backend] Installing dependencies…"
  "$BACKEND/.venv/bin/pip" install -q -r "$BACKEND/requirements.txt"
fi

echo "[backend] Starting FastAPI on http://localhost:8001"
cd "$BACKEND"
.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8001 --reload &
BACKEND_PID=$!

# ── Frontend ─────────────────────────────────────────────────────────────────
FRONTEND="$SCRIPT_DIR/frontend"

if [ ! -d "$FRONTEND/node_modules" ]; then
  echo "[frontend] Installing npm packages…"
  cd "$FRONTEND"
  npm install
fi

echo "[frontend] Starting Vite dev server on http://localhost:5173"
cd "$FRONTEND"
npm run dev &
FRONTEND_PID=$!

echo ""
echo "  Backend : http://localhost:8001"
echo "  Frontend: http://localhost:5173"
echo ""
echo "Press Ctrl+C to stop both servers."

trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit 0" INT TERM
wait
