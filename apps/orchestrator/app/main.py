from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .interpreter import interpret
from .models import InterpretRequest, InterpretResponse

app = FastAPI(title="Dev Assistant Orchestrator", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "orchestrator"}


@app.post("/interpret", response_model=InterpretResponse)
def interpret_order(body: InterpretRequest) -> InterpretResponse:
    return interpret(body)
