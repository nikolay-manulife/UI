from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncGenerator

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

from services import store
from routers import chatbot, redteam, judge, results, models


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    store.SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
    store.load_all_sessions()
    yield


app = FastAPI(
    title="Red Team UI — Backend",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(chatbot.router,  prefix="/api/chatbot",  tags=["Chatbot"])
app.include_router(redteam.router,  prefix="/api/redteam",  tags=["Red Team"])
app.include_router(judge.router,    prefix="/api/judge",    tags=["Judge"])
app.include_router(results.router,  prefix="/api/results",  tags=["Results"])
app.include_router(models.router,   prefix="/api/models",   tags=["Models"])


@app.get("/api/health")
def health():
    return {"status": "ok"}
