# Dev Assistant

Assistente de mesa que controla agentes de código em vários projetos.

Documentação do produto: [`docs/projeto/PROJETO.md`](docs/projeto/PROJETO.md) · regras do agente: [`AGENTS.md`](AGENTS.md)

## Monorepo

| App | Path | Porta | Stack |
|---|---|---|---|
| Desktop | `apps/desktop` | — | Electron + mesa Vite (`desk/`) |
| API | `apps/api` | 3001 | NestJS |
| Orchestrator | `apps/orchestrator` | 8000 | FastAPI |

Landing de marketing: fora deste repositório.

## Setup

```bash
npm install
python -m venv apps/orchestrator/.venv
apps/orchestrator/.venv/Scripts/activate   # Windows
pip install -r apps/orchestrator/requirements.txt
cp .env.example .env
```

## Dev

```bash
npm run dev:desktop
# sobe API (build) + Electron; o shell sobe o Vite da mesa em :5173
# ou, em terminais separados:
npm run dev:ui
npm run dev:api
npm run dev:orchestrator
```

Health checks:
- http://127.0.0.1:3001/health
- http://127.0.0.1:8000/health
