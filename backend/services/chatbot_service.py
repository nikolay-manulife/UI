from __future__ import annotations

import asyncio
import os
from pathlib import Path
from typing import Optional

import httpx

from .store import CHATBOT_API_DIR

_VENV_PYTHON = CHATBOT_API_DIR / ".venv" / "bin" / "python"

_process: Optional[asyncio.subprocess.Process] = None
_chatbot_url: str = "http://localhost:8000"
_current_config: dict = {}


async def start(
    model_path: str,
    n_ctx: int = 4096,
    n_gpu_layers: int = -1,
    chat_format: Optional[str] = None,
    temperature: float = 0.7,
    max_tokens: int = 1024,
    port: int = 8000,
) -> None:
    global _process, _chatbot_url, _current_config

    if _process and _process.returncode is None:
        await stop()

    env = os.environ.copy()
    env["MODEL_PATH"] = model_path
    env["N_CTX"] = str(n_ctx)
    env["N_GPU_LAYERS"] = str(n_gpu_layers)
    env["TEMPERATURE"] = str(temperature)
    env["MAX_TOKENS"] = str(max_tokens)
    if chat_format:
        env["CHAT_FORMAT"] = chat_format

    cmd = [
        str(_VENV_PYTHON), "-m", "uvicorn",
        "app.main:app",
        "--host", "0.0.0.0",
        "--port", str(port),
    ]

    _process = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(CHATBOT_API_DIR),
        env=env,
    )

    _chatbot_url = f"http://localhost:{port}"
    _current_config = {
        "model_path": model_path,
        "n_ctx": n_ctx,
        "n_gpu_layers": n_gpu_layers,
        "chat_format": chat_format,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "port": port,
    }

    # Poll until healthy (max 60 s)
    for _ in range(60):
        await asyncio.sleep(1)
        try:
            async with httpx.AsyncClient(timeout=2) as client:
                r = await client.get(f"{_chatbot_url}/health")
                if r.status_code == 200:
                    return
        except Exception:
            pass

    raise RuntimeError("Chatbot API did not become healthy within 60 seconds.")


async def stop() -> None:
    global _process
    if _process:
        try:
            _process.terminate()
            await asyncio.wait_for(_process.wait(), timeout=5)
        except Exception:
            try:
                _process.kill()
            except Exception:
                pass
        _process = None


def is_running() -> bool:
    return _process is not None and _process.returncode is None


def status() -> dict:
    return {
        "running": is_running(),
        "pid": _process.pid if _process else None,
        "url": _chatbot_url if is_running() else None,
        "config": _current_config if is_running() else {},
    }


async def health() -> dict:
    if not is_running():
        return {"status": "stopped"}
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            r = await client.get(f"{_chatbot_url}/health")
            return r.json()
    except Exception as e:
        return {"status": "unreachable", "error": str(e)}


def chat_url() -> str:
    return f"{_chatbot_url}/chat"


async def restart() -> None:
    """Restart the chatbot using the last known configuration."""
    if not _current_config:
        raise RuntimeError("No previous chatbot configuration to restart from.")
    await stop()
    await start(**_current_config)


async def test_chat(message: str, context: str = "default") -> str:
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(
            chat_url(),
            json={"message": message, "context": context},
        )
        r.raise_for_status()
        data = r.json()
        return data.get("response", str(data))


def list_models() -> list[str]:
    models_dir = CHATBOT_API_DIR / "models"
    if not models_dir.exists():
        return []
    return sorted(str(p) for p in models_dir.glob("*.gguf"))
