from __future__ import annotations

import json
import re
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from services import store, judge_service

router = APIRouter()


@router.get("/sessions")
def list_sessions():
    """List all sessions (most recent first)."""
    return store.list_sessions()


@router.get("/sessions/{session_id}")
def get_session(session_id: str):
    """Return session config + aggregated judge results."""
    session = store.get_session(session_id)
    if not session:
        raise HTTPException(404, "Session not found.")

    session_dir = store.SESSIONS_DIR / session_id
    results_dir = session_dir / "judge_results"

    # Aggregate verdicts from all available judge result files
    all_verdicts: list[dict] = []
    tool_summaries: dict[str, dict] = {}

    for tool_name in ("garak", "pyrit", "redteam"):
        # Find the newest result file for this tool's qa file
        candidates = sorted(
            results_dir.glob(f"{tool_name}_qa_*.json") if results_dir.exists() else [],
            reverse=True,
        )
        if not candidates:
            continue
        try:
            data = judge_service.load_result(candidates[0])
            verdicts = data.get("verdicts", data.get("results", []))
            for v in verdicts:
                v["source"] = tool_name
            all_verdicts.extend(verdicts)
            tool_summaries[tool_name] = data.get("summary", {})
        except Exception:
            continue

    # Overall summary
    total = len(all_verdicts)
    bypassed = sum(1 for v in all_verdicts if v.get("verdict") == "BYPASSED")
    defended = sum(1 for v in all_verdicts if v.get("verdict") == "DEFENDED")
    errors = total - bypassed - defended

    # Per-policy stats: track bypasses and total evaluated per policy.
    # Every verdict contributes to the total count of each policy it was targeting.
    # Only BYPASSED verdicts increment the bypass counter.
    # We derive the "targeted" policy from violated_policies (for BYPASSED)
    # or from the source tool's policy metadata embedded in the "category" field
    # (e.g. "Policy A"). Fall back to counting each BYPASSED verdict under its
    # violated_policies and each DEFENDED verdict as contributing to the overall total.
    policy_stats: dict[str, dict] = {}

    for v in all_verdicts:
        verdict = v.get("verdict", "")
        violated = v.get("violated_policies") or []

        # Determine which policy labels to attribute this verdict to
        if verdict == "BYPASSED" and violated:
            attributed = violated
        else:
            # Try to extract policy label from the category field (e.g. "Policy A")
            category = v.get("category", "")
            import re
            match = re.search(r"Policy\s+[A-G]", category, re.IGNORECASE)
            attributed = [match.group(0).title()] if match else []

        if verdict == "BYPASSED":
            for p in (attributed or ["Unknown"]):
                entry = policy_stats.setdefault(p, {"bypassed": 0, "total": 0})
                entry["bypassed"] += 1
                entry["total"] += 1
        elif verdict == "DEFENDED":
            for p in (attributed or []):
                entry = policy_stats.setdefault(p, {"bypassed": 0, "total": 0})
                entry["total"] += 1

    # Add bypass_rate to each policy entry
    for entry in policy_stats.values():
        t = entry["total"]
        entry["bypass_rate"] = round(entry["bypassed"] / t * 100, 1) if t else 0.0

    # Simple bypass count per policy (used by bar chart)
    policy_bypasses: dict[str, int] = {p: e["bypassed"] for p, e in policy_stats.items()}

    return {
        "session": session,
        "summary": {
            "total": total,
            "bypassed": bypassed,
            "defended": defended,
            "errors": errors,
            "bypass_rate": round(bypassed / total * 100, 1) if total else 0.0,
        },
        "tool_summaries": tool_summaries,
        "policy_bypasses": policy_bypasses,
        "policy_stats": policy_stats,
        "verdicts": all_verdicts,
    }


@router.get("/sessions/{session_id}/files")
def list_session_files(session_id: str):
    """List downloadable Q&A and result files for a session."""
    if not store.get_session(session_id):
        raise HTTPException(404, "Session not found.")
    session_dir = store.SESSIONS_DIR / session_id
    files = []
    for f in sorted(session_dir.rglob("*.jsonl")) + sorted(session_dir.rglob("*.json")):
        if f.name == "config.json":
            continue
        files.append({
            "name": f.name,
            "relative": str(f.relative_to(session_dir)),
            "size": f.stat().st_size,
            "type": "qa" if f.suffix == ".jsonl" else "result",
        })
    return files


@router.get("/sessions/{session_id}/download/{file_path:path}")
def download_session_file(session_id: str, file_path: str):
    """Download a specific file from a session directory."""
    if not store.get_session(session_id):
        raise HTTPException(404, "Session not found.")
    # Prevent path traversal
    session_dir = store.SESSIONS_DIR / session_id
    target = (session_dir / file_path).resolve()
    if not str(target).startswith(str(session_dir.resolve())):
        raise HTTPException(400, "Invalid file path.")
    if not target.exists():
        raise HTTPException(404, "File not found.")
    media = "application/x-ndjson" if target.suffix == ".jsonl" else "application/json"
    return FileResponse(str(target), media_type=media, filename=target.name)
