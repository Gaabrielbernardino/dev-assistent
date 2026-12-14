import os
from urllib.parse import urlparse

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .interpreter import interpret
from .models import InterpretRequest, InterpretResponse

DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://127.0.0.1:3001",
    "http://localhost:3001",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
)


def _normalize_origin(raw: str) -> str | None:
    candidate = raw.strip()
    if not candidate or candidate == "*":
        return None
    parsed = urlparse(candidate)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return f"{parsed.scheme}://{parsed.netloc}"


def resolve_cors_origins(raw: str | None = None) -> list[str]:
    configured = raw if raw is not None else os.environ.get("ORCHESTRATOR_CORS_ORIGINS")
    if configured is not None and configured.strip():
        origins: list[str] = []
        for part in configured.split(","):
            normalized = _normalize_origin(part)
            if normalized and normalized not in origins:
                origins.append(normalized)
        return origins
    return list(DEFAULT_CORS_ORIGINS)


app = FastAPI(title="Dev Assistant Orchestrator", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=resolve_cors_origins(),
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "orchestrator"}


@app.post("/interpret", response_model=InterpretResponse)
def interpret_order(body: InterpretRequest) -> InterpretResponse:
    return interpret(body)
