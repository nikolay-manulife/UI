from __future__ import annotations

import httpx
from fastapi import APIRouter

from services import chatbot_service

router = APIRouter()


@router.get("/gguf")
def list_gguf_models():
    """List available .gguf model files in chatbot-api/models/."""
    return {"models": chatbot_service.list_models()}


@router.get("/ollama")
async def list_ollama_models(ollama_url: str = "http://localhost:11434"):
    """List locally available Ollama models."""
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            r = await client.get(f"{ollama_url}/api/tags")
            r.raise_for_status()
            data = r.json()
            return {"models": [m["name"] for m in data.get("models", [])]}
    except Exception as exc:
        return {"models": [], "error": str(exc)}


@router.get("/probe-counts")
def probe_counts():
    """All three tools generate probes dynamically — no static cap."""
    return {
        "garak": "unlimited (LLM-generated)",
        "pyrit": "unlimited (LLM-generated)",
        "redteam": "unlimited (LLM-generated)",
    }
