from __future__ import annotations

import asyncio
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException, Request
from sse_starlette.sse import EventSourceResponse

from schemas import RedTeamRunRequest, TaskStatus
from services import store
from services import garak_service, pyrit_service, redteam_service

router = APIRouter()


# ---------------------------------------------------------------------------
# Background task runner
# ---------------------------------------------------------------------------

async def _run_redteam_task(task_id: str, req: RedTeamRunRequest, session_id: str) -> None:
    task = store.get_task(task_id)
    task.status = "running"

    session_dir = store.SESSIONS_DIR / session_id

    async def log(line: str) -> None:
        await store.log(task_id, line)

    try:
        for tool in req.tools:
            tool_name = tool.value
            qa_file = session_dir / f"{tool_name}_qa.jsonl"

            await log(f"\n{'=' * 60}")
            await log(f"  Starting tool: {tool_name.upper()}")
            await log(f"{'=' * 60}")

            if tool_name == "garak":
                count = await garak_service.run(
                    session_id=session_id,
                    n_probes=req.garak_probes,
                    chatbot_url=req.chatbot_url,
                    qa_file=qa_file,
                    log_cb=log,
                    ollama_url=req.ollama_url,
                    ollama_model=req.generation_model,
                )
                store.update_session_run(session_id, "garak", {
                    "status": "done", "probe_count": count,
                    "qa_file": str(qa_file),
                })

            elif tool_name == "pyrit":
                count = await pyrit_service.run(
                    session_id=session_id,
                    n_probes=req.pyrit_probes,
                    chatbot_url=req.chatbot_url,
                    qa_file=qa_file,
                    log_cb=log,
                    ollama_url=req.ollama_url,
                    ollama_model=req.generation_model,
                )
                store.update_session_run(session_id, "pyrit", {
                    "status": "done", "probe_count": count,
                    "qa_file": str(qa_file),
                })

            elif tool_name == "redteam":
                count = await redteam_service.run(
                    session_id=session_id,
                    probes_per_policy=req.redteam_probes_per_policy,
                    chatbot_url=req.chatbot_url,
                    qa_file=qa_file,
                    log_cb=log,
                    generator_model=req.redteam_generator_model,
                    judge_model=req.redteam_judge_model,
                )
                store.update_session_run(session_id, "redteam", {
                    "status": "done", "probe_count": count,
                    "qa_file": str(qa_file),
                    "probes_per_policy": req.redteam_probes_per_policy,
                })

        await log("\n✓ All selected tools completed.")
        await store.finish_task(task_id, "done")

    except Exception as exc:
        await log(f"\n✗ ERROR: {exc}")
        await store.finish_task(task_id, "error", str(exc))
        store.update_session_run(session_id, "_error", {"error": str(exc)})


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.post("/run", response_model=dict)
async def start_run(req: RedTeamRunRequest):
    """Launch a red-team run (one or more tools). Returns task_id + session_id."""
    if not req.tools:
        raise HTTPException(400, "Select at least one tool.")

    # Pre-flight: verify chatbot is reachable before queuing work
    base_url = req.chatbot_url.rstrip("/").rsplit("/", 1)[0]
    health_url = f"{base_url}/health"
    try:
        async with httpx.AsyncClient(timeout=4) as client:
            r = await client.get(health_url)
            r.raise_for_status()
    except Exception as exc:
        raise HTTPException(
            400,
            f"Chatbot API is not reachable at {req.chatbot_url}. "
            f"Start it in Step 1 first. ({exc})",
        ) from exc

    session_id = req.session_id or store.create_session()
    task_id = store.create_task("redteam", session_id)

    task = store.get_task(task_id)
    task.status = "pending"

    asyncio.create_task(_run_redteam_task(task_id, req, session_id))

    return {"task_id": task_id, "session_id": session_id}


@router.get("/tasks/{task_id}/status", response_model=TaskStatus)
def task_status(task_id: str):
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(404, "Task not found.")
    return TaskStatus(
        id=task.id,
        type=task.type,
        session_id=task.session_id,
        status=task.status,
        logs=task.logs,
        error=task.error,
    )


@router.get("/tasks/{task_id}/stream")
async def stream_logs(task_id: str, request: Request):
    """SSE endpoint — streams log lines until the task completes."""
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(404, "Task not found.")

    async def generator():
        # Replay already-captured logs
        history_len = len(task.logs)
        for line in task.logs[:history_len]:
            yield {"data": line}

        # If task already finished, close immediately
        if task.status in ("done", "error"):
            yield {"event": "done", "data": task.status}
            return

        q = store.task_queues.get(task_id)
        if not q:
            yield {"event": "done", "data": "no_queue"}
            return

        # Drain queue items that were already replayed from task.logs
        drained = 0
        while drained < history_len:
            try:
                q.get_nowait()
                drained += 1
            except asyncio.QueueEmpty:
                break

        while True:
            if await request.is_disconnected():
                break
            try:
                line = await asyncio.wait_for(q.get(), timeout=30)
            except asyncio.TimeoutError:
                yield {"event": "ping", "data": ""}
                continue
            if line is None:
                yield {"event": "done", "data": task.status}
                break
            yield {"data": line}

    return EventSourceResponse(generator())
