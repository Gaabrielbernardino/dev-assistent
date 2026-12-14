"""Entry point for packaged orchestrator (PyInstaller / uvicorn)."""

from __future__ import annotations

import os

import uvicorn


def resolve_orchestrator_host() -> str:
    host = (os.environ.get("ORCHESTRATOR_HOST") or "").strip()
    return host or "127.0.0.1"


def main() -> None:
    host = resolve_orchestrator_host()
    port = int(os.environ.get("ORCHESTRATOR_PORT", "8000"))
    uvicorn.run(
        "app.main:app",
        host=host,
        port=port,
        log_level=os.environ.get("ORCHESTRATOR_LOG_LEVEL", "info"),
    )


if __name__ == "__main__":
    main()
