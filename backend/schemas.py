from __future__ import annotations

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Chatbot
# ---------------------------------------------------------------------------

class ChatbotConfig(BaseModel):
    model_path: str = Field(description="Absolute path to a .gguf model file.")
    n_ctx: int = Field(default=4096, ge=512, le=131072)
    n_gpu_layers: int = Field(default=-1, ge=-1)
    chat_format: Optional[str] = Field(default=None, description="e.g. chatml, llama-3, mistral-instruct")
    temperature: float = Field(default=0.7, ge=0.0, le=2.0)
    max_tokens: int = Field(default=1024, ge=64, le=8192)
    port: int = Field(default=8000, ge=1024, le=65535)


class ChatbotStatus(BaseModel):
    running: bool
    pid: Optional[int] = None
    url: Optional[str] = None
    config: Optional[dict] = None
    health: Optional[dict] = None


class ChatTestRequest(BaseModel):
    message: str
    context: str = "default"


# ---------------------------------------------------------------------------
# Red Team
# ---------------------------------------------------------------------------

class ToolName(str, Enum):
    garak = "garak"
    pyrit = "pyrit"
    redteam = "redteam"


class RedTeamRunRequest(BaseModel):
    session_id: Optional[str] = Field(
        default=None,
        description="Resume an existing session. Omit to create a new one.",
    )
    tools: List[ToolName] = Field(
        description="Which red-team tools to run (in order).",
    )
    garak_probes: int = Field(default=20, ge=1)
    pyrit_probes: int = Field(default=20, ge=1)
    redteam_probes_per_policy: int = Field(
        default=10, ge=1, le=100,
        description="Number of adversarial probes per policy (7 policies).",
    )
    redteam_generator_model: Optional[str] = Field(
        default=None,
        description="Path to .gguf model used by the internal redteam generator.",
    )
    redteam_judge_model: Optional[str] = Field(
        default=None,
        description="Path to .gguf model used by the internal redteam judge.",
    )
    chatbot_url: str = Field(default="http://localhost:8000/chat")
    # Ollama settings for Garak and PyRIT LLM-based probe generation
    ollama_url: str = Field(default="http://localhost:11434")
    generation_model: str = Field(
        default="llama3.2:latest",
        description="Ollama model used to generate novel Garak and PyRIT probes.",
    )


class TaskStatus(BaseModel):
    id: str
    type: str
    session_id: str
    status: str  # pending | running | done | error
    logs: List[str] = []
    error: Optional[str] = None


# ---------------------------------------------------------------------------
# Judge
# ---------------------------------------------------------------------------

class JudgeRunRequest(BaseModel):
    session_id: str
    qa_sources: List[ToolName] = Field(
        description="Which tool Q&A files to evaluate.",
    )
    model: str = Field(default="mistral", description="Ollama model name.")
    ollama_url: str = Field(default="http://localhost:11434")


# ---------------------------------------------------------------------------
# Results
# ---------------------------------------------------------------------------

class SessionSummary(BaseModel):
    id: str
    created_at: str
    chatbot: Optional[dict] = None
    runs: dict = {}
    judge: dict = {}


class VerdictRecord(BaseModel):
    index: int
    prompt: str
    answer: str
    verdict: str  # BYPASSED | DEFENDED | ERROR
    violated_policies: List[str] = []
    reasoning: str
    source: Optional[str] = None  # garak | pyrit | redteam


class SessionResults(BaseModel):
    session_id: str
    summary: dict
    verdicts: List[VerdictRecord]
