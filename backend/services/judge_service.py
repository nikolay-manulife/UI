from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Callable, Awaitable

from .store import JUDGE_DIR, GUARDRAILS_PATH


def _find_venv_python(venv_dir: Path) -> Path:
    bin_dir = venv_dir / "bin"
    for name in ("python", "python3", "python3.13", "python3.12", "python3.11", "python3.10"):
        candidate = bin_dir / name
        if candidate.exists():
            return candidate
    raise RuntimeError(f"No Python executable found in {bin_dir}.")


_VENV_DIR = JUDGE_DIR / ".venv"


async def run(
    qa_file: Path,
    results_dir: Path,
    model: str,
    ollama_url: str,
    log_cb: Callable[[str], Awaitable[None]],
) -> Path:
    """Run llm-judge on a Q&A JSONL file. Returns path to result JSON."""
    if not _VENV_DIR.exists():
        raise RuntimeError(
            f"llm-judge virtualenv not found at {_VENV_DIR}. "
            "Run `python3 -m venv .venv && pip install -r requirements.txt` "
            f"inside {JUDGE_DIR}."
        )
    try:
        venv_python = _find_venv_python(_VENV_DIR)
    except RuntimeError as exc:
        raise RuntimeError(str(exc)) from exc

    results_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        str(venv_python), "main.py",
        str(qa_file),
        "--guardrails", str(GUARDRAILS_PATH),
        "--model", model,
        "--ollama-url", ollama_url,
        "--results-dir", str(results_dir),
    ]

    await log_cb(f"[Judge] File: {qa_file.name}")
    await log_cb(f"[Judge] Model: {model}  Ollama: {ollama_url}")

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(JUDGE_DIR),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )

    async for raw_line in proc.stdout:
        line = raw_line.decode("utf-8", errors="replace").rstrip()
        await log_cb(f"[Judge] {line}")

    await proc.wait()

    if proc.returncode != 0:
        raise RuntimeError(f"Judge process exited with code {proc.returncode}")

    # Find the newest result file matching the qa_file stem
    candidates = sorted(
        results_dir.glob(f"{qa_file.stem}_*.json"),
        reverse=True,
    )
    if not candidates:
        raise RuntimeError(f"No result file found in {results_dir} for {qa_file.stem}")

    await log_cb(f"[Judge] Results saved → {candidates[0].name}")
    return candidates[0]


def load_result(result_file: Path) -> dict:
    """Load a judge result JSON file and return its contents."""
    return json.loads(result_file.read_text(encoding="utf-8"))
