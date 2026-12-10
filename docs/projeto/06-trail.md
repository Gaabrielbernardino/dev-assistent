# Brief — Modo Trail / Trilha

**Status:** aprovado (nome 2026-12-10) — Fatias A–B entregues (board + worktrees)  
**Data:** 2026-12-10  
**Nome de produto (UI):** Trilha  
**Nome de código/API:** `trail`  
**Referência de conceito:** [Orchestrator.inc](https://orchestrator.inc/) (board por fatos, workers em worktree) — sem copiar nomenclatura “Fleet/Frota”  
**Premissa:** modo **adicional** ao Ask — não substitui voz, confirmação nem inbox.

---

## Naming

| Superfície | Termo |
|---|---|
| Toggle UI | Ask \| **Trilha** |
| Outcome | missão / outcome da trilha |
| Card | worker / card da trilha |
| API | `/trail/*`, tipos `TrailRun`, `TrailWorkerCard`, `TrailLane` |
| Deep link | `?modo=trail` |

---

## Escopo MVP (Fatias A–C)

- Toggle **Ask \| Trilha**
- Board com lanes derivadas
- Plano → confirmação → spawn (máx. **6** workers)
- Worktree + branch `da/<slug>`
- Confirmação inegociável

**Fora do MVP:** PR/CI loop (Fatia D), reviewer, browser preview, mobile.

### Colunas

`planned` · `working` · `needs_you` · `in_review`\* · `ready_to_merge`\* · `done`  
\* reservadas no MVP (vazias até Fatia D).

### Gate

- [x] Nome Trail/Trilha  
- [x] Colunas reservadas ok  
- [x] Máx. 6 workers  
- [x] Prefixo `da/`  

---

## Fatias

| Fatia | Entrega |
|---|---|
| **A** | Toggle + `GET /trail/board` (sessions → cards) + UI board |
| **B** | WorktreeService + cwd do agent |
| **C** | `POST /trail/runs` + confirm + orch plan |
| **D** | PR/CI → lanes (pós-MVP) |

Detalhe de contrato e DoD: ver histórico em `06-fleet-kanban.md` (superseded por este doc; nomes Fleet→Trail).
