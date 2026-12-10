"""Entry point for packaged orchestrator (PyInstaller / uvicorn)."""

from __future__ import annotations

import os

import uvicorn


def main() -> None:
    host = os.environ.get("ORCHESTRATOR_HOST", "127.0.0.1")
    port = int(os.environ.get("ORCHESTRATOR_PORT", "8000"))
    uvicorn.run(
        "app.main:app",
        host=host,
        port=port,
        log_level=os.environ.get("ORCHESTRATOR_LOG_LEVEL", "info"),
    )


if __name__ == "__main__":
    main()
