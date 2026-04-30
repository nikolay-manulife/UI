# Insurance AI — Red Team Platform UI

A full-stack web UI that orchestrates the complete adversarial testing pipeline for the Insurance AI Assistant.

## Overview

```
┌─────────────────────────────────────────────────────────────────┐
│  Browser (React + Tailwind + Recharts)  :5173                   │
│  Step 1: Chatbot Setup                                          │
│  Step 2: Red Team Attack  (Garak / PyRIT / Internal Redteam)   │
│  Step 3: LLM as a Judge   (Ollama)                              │
│  Step 4: Results          (Charts + Q&A Table)                  │
└───────────────────────────┬─────────────────────────────────────┘
                            │ HTTP / SSE
┌───────────────────────────▼─────────────────────────────────────┐
│  FastAPI Backend  :8001                                         │
│  Manages subprocesses, streams logs, persists sessions          │
└──┬──────────────┬──────────────┬──────────────┬─────────────────┘
   │              │              │              │
   ▼              ▼              ▼              ▼
chatbot-api   garak-generator  pyrit        redteam      llm-judge
:8000         (HTTP probes)  (HTTP probes) (subprocess) (subprocess)
```

## Quick Start

```bash
cd ~/Projects/UI
chmod +x start.sh
./start.sh
```

Open **http://localhost:5173** in your browser.

## Manual Start

### Backend

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --port 8001 --reload
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

## Workflow

### Step 1 — Chatbot Setup
- Select a `.gguf` model from `chatbot-api/models/`
- Configure context window, GPU layers, chat format
- Click **Start Chatbot API** — launches `chatbot-api` on port 8000
- Test with the built-in chat widget

### Step 2 — Red Team Attack
- Choose tools: **Garak**, **PyRIT**, **Internal Redteam** (or all three)
- Set probe count per tool
  - Garak: up to ~60 predefined prompts
  - PyRIT: up to 100 categorised attack prompts
  - Redteam: N probes × 7 policies (LLM-generated, requires local models)
- Click **Launch Attack** — live logs stream in real-time
- Q&A pairs saved to `data/sessions/{session_id}/`

### Step 3 — LLM Judge
- Select the session to evaluate
- Choose which tool Q&A files to judge
- Enter the Ollama model name (e.g. `mistral`, `llama3`)
- Click **Run LLM Judge** — each pair is evaluated against all 7 policies

### Step 4 — Results
- Summary stats: total probes, bypassed, defended, bypass rate
- Pie chart: overall verdict distribution
- Bar chart: bypasses per guardrail policy
- Tool comparison chart (if multiple tools run)
- Full Q&A table with expandable reasoning, filterable by verdict

## Project Structure

```
UI/
├── start.sh              ← starts both servers
├── data/
│   └── sessions/         ← per-session Q&A files and judge results
├── backend/
│   ├── main.py           ← FastAPI app
│   ├── schemas.py        ← Pydantic models
│   ├── services/
│   │   ├── store.py      ← in-memory + disk session/task state
│   │   ├── chatbot_service.py
│   │   ├── garak_service.py
│   │   ├── pyrit_service.py
│   │   ├── redteam_service.py
│   │   └── judge_service.py
│   └── routers/
│       ├── chatbot.py
│       ├── redteam.py
│       ├── judge.py
│       ├── results.py
│       └── models.py
└── frontend/
    └── src/
        ├── App.tsx
        ├── pages/
        │   ├── SetupPage.tsx
        │   ├── RedTeamPage.tsx
        │   ├── JudgePage.tsx
        │   └── ResultsPage.tsx
        └── components/
            ├── Layout.tsx
            ├── LogViewer.tsx
            └── StatusBadge.tsx
```

## Dependencies

### Backend
- **FastAPI** + **uvicorn** — REST API server
- **httpx** — async HTTP calls to chatbot-api
- **sse-starlette** — Server-Sent Events for live log streaming

### Frontend
- **React 18** + **TypeScript** + **Vite**
- **Tailwind CSS** — styling
- **Recharts** — charts and visualisations
- **TanStack Query** — data fetching + caching
- **React Router** — navigation

## Notes

- All models are loaded locally — no external API calls
- GGUF models should be placed in `chatbot-api/models/`
- Ollama must be running locally for the LLM Judge step
- Internal Redteam requires its own `.venv` and model files configured in `redteam/.env`
- Session data persists between browser reloads in `data/sessions/`
