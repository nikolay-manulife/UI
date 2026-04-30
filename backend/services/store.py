from __future__ import annotations

import asyncio
import json
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
import os

load_dotenv()

# ---------------------------------------------------------------------------
# Directory layout
# ---------------------------------------------------------------------------

_HERE = Path(__file__).parent.parent  # UI/backend/
_PROJECTS = _HERE.parent.parent        # ~/Projects/

DATA_DIR = Path(os.getenv("DATA_DIR", "") or (_HERE.parent / "data"))
SESSIONS_DIR = DATA_DIR / "sessions"

CHATBOT_API_DIR = Path(os.getenv("CHATBOT_API_DIR", "") or (_PROJECTS / "chatbot-api"))
REDTEAM_DIR     = Path(os.getenv("REDTEAM_DIR",     "") or (_PROJECTS / "redteam"))
GARAK_DIR       = Path(os.getenv("GARAK_DIR",       "") or (_PROJECTS / "garak-generator"))
PYRIT_DIR       = Path(os.getenv("PYRIT_DIR",       "") or (_PROJECTS / "pyrit"))
JUDGE_DIR       = Path(os.getenv("JUDGE_DIR",       "") or (_PROJECTS / "llm-judge"))
GUARDRAILS_PATH = CHATBOT_API_DIR / "config" / "guardrails.yaml"

# ---------------------------------------------------------------------------
# In-memory state
# ---------------------------------------------------------------------------

@dataclass
class TaskState:
    id: str
    type: str
    session_id: str
    status: str = "pending"   # pending | running | done | error
    logs: list = field(default_factory=list)
    error: Optional[str] = None


sessions: dict[str, dict] = {}
tasks: dict[str, TaskState] = {}
task_queues: dict[str, asyncio.Queue] = {}


# ---------------------------------------------------------------------------
# Session helpers
# ---------------------------------------------------------------------------

def create_session(chatbot_config: dict | None = None) -> str:
    session_id = uuid.uuid4().hex[:8]
    session_dir = SESSIONS_DIR / session_id
    session_dir.mkdir(parents=True, exist_ok=True)

    record = {
        "id": session_id,
        "created_at": datetime.now().isoformat(),
        "chatbot": chatbot_config or {},
        "runs": {},
        "judge": {},
    }
    sessions[session_id] = record
    _persist_session(session_id)
    return session_id


def update_session_run(session_id: str, tool: str, info: dict) -> None:
    s = sessions.get(session_id)
    if s:
        s["runs"].setdefault(tool, {}).update(info)
        _persist_session(session_id)


def update_session_judge(session_id: str, info: dict) -> None:
    s = sessions.get(session_id)
    if s:
        s["judge"].update(info)
        _persist_session(session_id)


def _persist_session(session_id: str) -> None:
    s = sessions.get(session_id)
    if s:
        p = SESSIONS_DIR / session_id / "config.json"
        p.write_text(json.dumps(s, indent=2))


def load_all_sessions() -> None:
    """Reload sessions from disk (called at startup).

    Also reconciles run metadata from files on disk so that sessions from
    previous server runs show correct probe counts and judge status.
    """
    if not SESSIONS_DIR.exists():
        return
    for session_dir in sorted(SESSIONS_DIR.iterdir()):
        if not session_dir.is_dir():
            continue
        cfg = session_dir / "config.json"
        if not cfg.exists():
            continue
        try:
            data = json.loads(cfg.read_text())
            sid = data.get("id")
            if not sid:
                continue

            # Reconcile runs from QA files that exist on disk but may not be
            # reflected in config.json (e.g. from a previous server process).
            for tool in ("garak", "pyrit", "redteam"):
                qa_file = session_dir / f"{tool}_qa.jsonl"
                if qa_file.exists() and tool not in data.get("runs", {}):
                    # Count lines for probe count
                    try:
                        count = sum(1 for _ in qa_file.open())
                    except Exception:
                        count = 0
                    data.setdefault("runs", {})[tool] = {
                        "status": "done",
                        "probe_count": count,
                        "qa_file": str(qa_file),
                    }

            # Reconcile judge results
            results_dir = session_dir / "judge_results"
            if results_dir.exists():
                for tool in ("garak", "pyrit", "redteam"):
                    candidates = sorted(results_dir.glob(f"{tool}_qa_*.json"), reverse=True)
                    if candidates and f"{tool}_result" not in data.get("judge", {}):
                        data.setdefault("judge", {})[f"{tool}_result"] = str(candidates[0])
                        data["judge"][f"{tool}_status"] = "done"

            sessions[sid] = data
            # Re-persist reconciled data
            cfg.write_text(json.dumps(data, indent=2))
        except Exception:
            pass


def list_sessions() -> list[dict]:
    return sorted(sessions.values(), key=lambda s: s["created_at"], reverse=True)


def get_session(session_id: str) -> dict | None:
    return sessions.get(session_id)


# ---------------------------------------------------------------------------
# Task helpers
# ---------------------------------------------------------------------------

def create_task(task_type: str, session_id: str) -> str:
    task_id = uuid.uuid4().hex[:8]
    task = TaskState(id=task_id, type=task_type, session_id=session_id)
    tasks[task_id] = task
    task_queues[task_id] = asyncio.Queue()
    return task_id


def get_task(task_id: str) -> TaskState | None:
    return tasks.get(task_id)


async def log(task_id: str, line: str) -> None:
    task = tasks.get(task_id)
    if task:
        task.logs.append(line)
    q = task_queues.get(task_id)
    if q:
        await q.put(line)


async def finish_task(task_id: str, status: str = "done", error: str | None = None) -> None:
    task = tasks.get(task_id)
    if task:
        task.status = status
        task.error = error
    q = task_queues.get(task_id)
    if q:
        await q.put(None)  # sentinel — signals SSE stream to close
