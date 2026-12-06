# Dev Assistant

Assistente de mesa por voz que controla agentes de código em vários projetos.

Documentação do produto: [`docs/projeto/PROJETO.md`](docs/projeto/PROJETO.md) · regras do agente: [`AGENTS.md`](AGENTS.md)

## Monorepo

| App | Path | Porta | Stack |
|---|---|---|---|
| Web | `apps/web` | 3000 | Next.js |
| API | `apps/api` | 3001 | NestJS |
| Orchestrator | `apps/orchestrator` | 8000 | FastAPI |

## Setup

```bash
npm install
python -m venv apps/orchestrator/.venv
apps/orchestrator/.venv/Scripts/activate   # Windows
pip install -r apps/orchestrator/requirements.txt
cp .env.example .env
```

## Dev (3 terminais)

```bash
npm run dev:web
npm run dev:api
npm run dev:orchestrator
```

Health checks:
- http://127.0.0.1:3000
- http://127.0.0.1:3001/health
- http://127.0.0.1:8000/health
