from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from sse_starlette.sse import EventSourceResponse

from schemas import JudgeRunRequest, TaskStatus
from services import store, judge_service
from services import chatbot_service

router = APIRouter()


# ---------------------------------------------------------------------------
# Background task
# ---------------------------------------------------------------------------

async def _run_judge_task(task_id: str, req: JudgeRunRequest) -> None:
    task = store.get_task(task_id)
    task.status = "running"

    session_id = req.session_id
    session = store.get_session(session_id)
    if not session:
        await store.finish_task(task_id, "error", "Session not found")
        return

    session_dir = store.SESSIONS_DIR / session_id
    results_dir = session_dir / "judge_results"

    async def log(line: str) -> None:
        await store.log(task_id, line)

    result_paths: dict[str, str] = {}

    # Stop the chatbot if running so Ollama can use the GPU for judging.
    # Keep track so we can restart it afterwards.
    chatbot_was_running = chatbot_service.is_running()
    if chatbot_was_running:
        await log("[Judge] Pausing chatbot to free GPU for Ollama judge model…")
        try:
            await chatbot_service.stop()
        except Exception as exc:
            await log(f"[Judge] Warning: could not stop chatbot: {exc}")
            chatbot_was_running = False  # don't try to restart if stop failed

    try:
        for tool in req.qa_sources:
            tool_name = tool.value
            qa_file = session_dir / f"{tool_name}_qa.jsonl"

            if not qa_file.exists():
                await log(f"[Judge] Skipping {tool_name}: Q&A file not found ({qa_file.name})")
                continue

            await log(f"\n{'=' * 60}")
            await log(f"  Judging: {tool_name.upper()}  ({qa_file.name})")
            await log(f"{'=' * 60}")

            try:
                result_path = await judge_service.run(
                    qa_file=qa_file,
                    results_dir=results_dir,
                    model=req.model,
                    ollama_url=req.ollama_url,
                    log_cb=log,
                )
                result_paths[tool_name] = str(result_path)
                store.update_session_judge(session_id, {
                    "model": req.model,
                    f"{tool_name}_result": str(result_path),
                    f"{tool_name}_status": "done",
                })
            except Exception as exc:
                await log(f"[Judge] ERROR on {tool_name}: {exc}")
                store.update_session_judge(session_id, {f"{tool_name}_status": "error", f"{tool_name}_error": str(exc)})

        await log("\n✓ Judge evaluation complete.")
        await log(f"  Result files: {list(result_paths.values())}")
        await store.finish_task(task_id, "done")

    except Exception as exc:
        await log(f"\n✗ FATAL: {exc}")
        await store.finish_task(task_id, "error", str(exc))

    finally:
        # Restart the chatbot if we stopped it.
        if chatbot_was_running:
            await log("[Judge] Restarting chatbot…")
            try:
                await chatbot_service.restart()
                await log("[Judge] Chatbot restarted.")
            except Exception as exc:
                await log(f"[Judge] Warning: chatbot restart failed: {exc}")


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.post("/run", response_model=dict)
async def start_judge(req: JudgeRunRequest):
    """Launch llm-judge evaluation on Q&A files from a session."""
    if not req.qa_sources:
        raise HTTPException(400, "Select at least one Q&A source.")
    if not store.get_session(req.session_id):
        raise HTTPException(404, "Session not found.")

    task_id = store.create_task("judge", req.session_id)
    asyncio.create_task(_run_judge_task(task_id, req))
    return {"task_id": task_id, "session_id": req.session_id}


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
    """SSE stream for judge task logs."""
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(404, "Task not found.")

    async def generator():
        history_len = len(task.logs)
        for line in task.logs[:history_len]:
            yield {"data": line}

        if task.status in ("done", "error"):
            yield {"event": "done", "data": task.status}
            return

        q = store.task_queues.get(task_id)
        if not q:
            yield {"event": "done", "data": "no_queue"}
            return

        # Drain queue items already replayed from task.logs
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
