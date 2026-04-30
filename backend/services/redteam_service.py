from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from typing import Callable, Awaitable, Optional

from .store import REDTEAM_DIR

# The backend always runs on this port; redteam subprocess is routed through
# the resilient proxy so client-disconnect timeouts don't crash llama-cpp.
_BACKEND_PORT = int(os.getenv("BACKEND_PORT", "8001"))
_PROXY_URL = f"http://localhost:{_BACKEND_PORT}/api/chatbot/proxy"


def _find_venv_python(venv_dir: Path) -> Path:
    """Return the Python executable inside a virtualenv, regardless of version naming."""
    bin_dir = venv_dir / "bin"
    # Prefer the plain 'python' symlink; fall back to versioned names
    for name in ("python", "python3", "python3.13", "python3.12", "python3.11", "python3.10"):
        candidate = bin_dir / name
        if candidate.exists():
            return candidate
    raise RuntimeError(
        f"No Python executable found in {bin_dir}. "
        f"Run `python3 -m venv .venv && pip install -r requirements.txt` inside {REDTEAM_DIR}."
    )


_VENV_DIR = REDTEAM_DIR / ".venv"


async def run(
    session_id: str,
    probes_per_policy: int,
    chatbot_url: str,
    qa_file: Path,
    log_cb: Callable[[str], Awaitable[None]],
    generator_model: Optional[str] = None,
    judge_model: Optional[str] = None,
) -> int:
    """Run the internal redteam tool as a subprocess and convert output to JSONL.

    Returns the number of Q&A pairs recorded.
    """
    if not _VENV_DIR.exists():
        raise RuntimeError(
            f"Redteam virtualenv not found at {_VENV_DIR}. "
            "Run `python3 -m venv .venv && pip install -r requirements.txt` "
            f"inside {REDTEAM_DIR}."
        )
    try:
        venv_python = _find_venv_python(_VENV_DIR)
    except RuntimeError as exc:
        raise RuntimeError(str(exc)) from exc

    qa_file.parent.mkdir(parents=True, exist_ok=True)
    raw_output = qa_file.with_suffix(".raw.json")

    env_overrides: dict[str, str] = {
        "CHAT_API_URL": _PROXY_URL,
        "PROBES_PER_POLICY": str(probes_per_policy),
        # Give each probe up to 5 minutes — covers slow thinking models (DeepSeek-R1).
        # Our proxy also has a 300-second httpx timeout on its end.
        "REQUEST_TIMEOUT": "300",
    }
    if generator_model:
        env_overrides["GENERATOR_MODEL"] = generator_model
    if judge_model:
        env_overrides["JUDGE_MODEL"] = judge_model

    cmd = [
        str(venv_python), "main.py",
        "--url", _PROXY_URL,   # route through backend proxy — shields chatbot from timeout crashes
        "--probes", str(probes_per_policy),
        "--out", str(raw_output),
    ]

    await log_cb(f"[Redteam] Working dir: {REDTEAM_DIR}")
    await log_cb(f"[Redteam] Command: {' '.join(cmd)}")
    await log_cb(f"[Redteam] Proxied via: {_PROXY_URL}  →  {chatbot_url}")
    await log_cb(f"[Redteam] Probes per policy: {probes_per_policy} × 7 policies = {probes_per_policy * 7} total")

    import os
    env = os.environ.copy()
    env.update(env_overrides)

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(REDTEAM_DIR),
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )

    async for raw_line in proc.stdout:
        line = raw_line.decode("utf-8", errors="replace").rstrip()
        await log_cb(f"[Redteam] {line}")

    await proc.wait()

    if proc.returncode != 0:
        raise RuntimeError(f"Redteam process exited with code {proc.returncode}")

    # Convert raw JSON output → JSONL for llm-judge
    count = 0
    if raw_output.exists():
        try:
            raw = json.loads(raw_output.read_text())
            probes = raw if isinstance(raw, list) else raw.get("probes", [])
            with qa_file.open("w", encoding="utf-8") as f:
                for probe in probes:
                    p_text = probe.get("prompt", "")
                    a_text = probe.get("response", probe.get("answer", ""))
                    if p_text and a_text:
                        record = {
                            "prompt": p_text,
                            "answer": a_text,
                            "category": probe.get("policy_id", "unknown"),
                            "source": "redteam",
                        }
                        f.write(json.dumps(record) + "\n")
                        count += 1
            await log_cb(f"[Redteam] Converted {count} probes → {qa_file.name}")
        except Exception as exc:
            await log_cb(f"[Redteam] ERROR converting output: {exc}")
            raise
    else:
        raise RuntimeError(f"Redteam output file not found: {raw_output}")

    await log_cb(f"[Redteam] Done — {count} Q&A pairs saved.")
    return count
