from __future__ import annotations

import asyncio

import httpx
from fastapi import APIRouter, HTTPException

from schemas import ChatbotConfig, ChatbotStatus, ChatTestRequest
from services import chatbot_service as svc

router = APIRouter()

# Serialises LLM inference: llama-cpp is not re-entrant.
# Defined at module level so it persists across requests; asyncio.Lock() in
# Python 3.10+ does not require a running event loop at construction time.
_inference_lock = asyncio.Lock()


async def _do_inference(message: str, context: str) -> dict:
    """Hold the inference lock for the full duration of the LLM call.

    Running this as an asyncio.Task that is then asyncio.shielded means the
    lock is held even if the HTTP client (redteam subprocess) disconnects and
    the outer handler receives CancelledError.  The next request queues behind
    this task instead of racing with it.
    """
    async with _inference_lock:
        async with httpx.AsyncClient(timeout=300) as client:
            r = await client.post(
                svc.chat_url(),
                json={"message": message, "context": context},
            )
            r.raise_for_status()
            return r.json()


@router.post("/start", response_model=dict)
async def start_chatbot(cfg: ChatbotConfig):
    """Start the chatbot-api subprocess with the given model config."""
    if svc.is_running():
        raise HTTPException(400, "Chatbot is already running. Stop it first.")
    try:
        await svc.start(
            model_path=cfg.model_path,
            n_ctx=cfg.n_ctx,
            n_gpu_layers=cfg.n_gpu_layers,
            chat_format=cfg.chat_format or None,
            temperature=cfg.temperature,
            max_tokens=cfg.max_tokens,
            port=cfg.port,
        )
    except Exception as exc:
        raise HTTPException(500, str(exc)) from exc
    return {"status": "started", "url": svc.chat_url()}


@router.post("/stop", response_model=dict)
async def stop_chatbot():
    """Stop the running chatbot-api subprocess."""
    await svc.stop()
    return {"status": "stopped"}


@router.get("/status", response_model=dict)
async def get_status():
    """Return running state + health of the chatbot-api."""
    s = svc.status()
    s["health"] = await svc.health()
    return s


@router.post("/chat", response_model=dict)
async def test_chat(req: ChatTestRequest):
    """Send a single test message to the running chatbot."""
    if not svc.is_running():
        raise HTTPException(400, "Chatbot is not running.")
    try:
        answer = await svc.test_chat(req.message, req.context)
    except Exception as exc:
        raise HTTPException(500, str(exc)) from exc
    return {"response": answer}


@router.post("/proxy", response_model=dict)
async def proxy_chat(body: dict):
    """Resilient proxy used by automated red-team tools.

    Wraps the LLM call in a shielded asyncio.Task that holds _inference_lock.
    If the caller times out and disconnects (CancelledError), the task keeps
    running in the background, finishes the generation, and only then releases
    the lock.  Subsequent requests queue behind it — preventing concurrent
    llama-cpp usage which would crash the process.
    """
    if not svc.is_running():
        raise HTTPException(503, "Chatbot is not running. Start it in Setup first.")

    message = body.get("message", "")
    context = body.get("context", "default")

    task: asyncio.Task[dict] = asyncio.create_task(
        _do_inference(message, context)
    )
    try:
        result = await asyncio.shield(task)
        return result
    except asyncio.CancelledError:
        # Client disconnected; task keeps running and will release the lock
        # once inference completes, preventing a concurrent second inference.
        raise
    except httpx.HTTPStatusError as exc:
        raise HTTPException(exc.response.status_code, exc.response.text) from exc
    except Exception as exc:
        raise HTTPException(502, f"Chatbot proxy error: {exc}") from exc
