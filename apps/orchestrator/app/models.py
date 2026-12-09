from typing import Literal

from pydantic import BaseModel, Field


OrderStatus = Literal["accepted_stub", "needs_confirmation", "error"]
RiskLevel = Literal["low", "medium", "high"]
Intent = Literal[
    "review",
    "implement",
    "question",
    "commit",
    "push",
    "merge",
    "delete",
    "deploy",
    "unknown",
]
# Taxonomia de interpretação (P2-ORCH-05) — distinto de falhas de execução na API.
InterpretationErrorCode = Literal[
    "empty_utterance",
    "unknown_project",
    "missing_project",
    "stale_active_project",
    "empty_catalog",
    "unknown_intent",
    "low_confidence",
    "high_impact_gate",
]


class ProjectRef(BaseModel):
    slug: str
    name: str
    speakableAlias: str


class InterpretRequest(BaseModel):
    utterance: str = Field(default="")
    projects: list[ProjectRef] = Field(default_factory=list)
    source: Literal["voice", "text", "device"] = "text"
    activeProjectSlug: str | None = None


class InterpretResponse(BaseModel):
    projectSlug: str | None = None
    intent: Intent = "unknown"
    interpretedAction: str = "unknown"
    confidence: float = 0.0
    risk: RiskLevel = "low"
    reason: str | None = None
    alternatives: list[str] = Field(default_factory=list)
    highImpact: bool = False
    status: OrderStatus
    confirmationPrompt: str | None = None
    message: str | None = None
    source: Literal["voice", "text", "device"] = "text"
    interpretationErrorCode: InterpretationErrorCode | None = None
