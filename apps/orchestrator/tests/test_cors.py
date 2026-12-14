from fastapi.middleware.cors import CORSMiddleware

from app.main import DEFAULT_CORS_ORIGINS, app, resolve_cors_origins
from run_server import resolve_orchestrator_host


def test_resolve_cors_origins_defaults_to_loopback() -> None:
    origins = resolve_cors_origins("")
    assert origins == list(DEFAULT_CORS_ORIGINS)
    assert "*" not in origins


def test_resolve_cors_origins_ignores_wildcard_and_normalizes() -> None:
    origins = resolve_cors_origins("*, http://127.0.0.1:4100/ , bad-value")
    assert origins == ["http://127.0.0.1:4100"]


def test_app_cors_middleware_uses_restricted_allowlist() -> None:
    cors_entries = [m for m in app.user_middleware if m.cls is CORSMiddleware]
    assert len(cors_entries) == 1
    kwargs = cors_entries[0].kwargs
    assert "*" not in kwargs["allow_origins"]
    assert "http://127.0.0.1:3001" in kwargs["allow_origins"]
    assert kwargs["allow_methods"] == ["GET", "POST", "OPTIONS"]
    assert kwargs["allow_headers"] == ["Content-Type", "Accept"]


def test_resolve_orchestrator_host_defaults_to_loopback(monkeypatch) -> None:
    monkeypatch.delenv("ORCHESTRATOR_HOST", raising=False)
    assert resolve_orchestrator_host() == "127.0.0.1"
    monkeypatch.setenv("ORCHESTRATOR_HOST", "   ")
    assert resolve_orchestrator_host() == "127.0.0.1"
    monkeypatch.setenv("ORCHESTRATOR_HOST", "::1")
    assert resolve_orchestrator_host() == "::1"
