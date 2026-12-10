# Brief — Modo Fleet / Kanban (estilo Orchestrator.inc)

> **Superseded / removido:** virou Trail/Trilha e depois foi pausado — ver `docs/projeto/06-trail.md`.

**Status:** superseded  
**Data:** 2026-12-10  
**Referência externa:** [Orchestrator.inc](https://orchestrator.inc/) (board por fatos, workers em worktree, loop até merge)  
**Premissa:** modo **adicional** ao Ask atual — não substitui voz, confirmação nem inbox.

---

## 1. Problema e resultado

Hoje a mesa governa bem **um pedido / uma sessão** (voz → confirmação → execução). Falta uma superfície para **outcome grande → vários workers em paralelo**, com visão de frota e prioridade no que precisa do humano.

**Resultado do MVP:** o usuário descreve um outcome (voz ou texto), confirma o plano, vê N workers no Kanban, e só é interrompido quando um card cai em **Needs you** — reusando `needs_confirmation` e gates de alto impacto.

---

## 2. Escopo

### Entra (MVP — Fatias A–C)

- Toggle de superfície na mesa: **Ask | Fleet**.
- Domínio `FleetRun` + `WorkerCard` (card = 1 work session enriquecida).
- Kanban com lanes **derivadas** (não drag-and-drop livre de status).
- Decomposição de outcome → plano → confirmação → spawn de N workers.
- Isolamento por **git worktree + branch** por worker.
- Clique no card abre a sessão Ask daquele worker (chat/progresso/confirmação existentes).
- Voz no Fleet: criar run, confirmar plano, focar card “needs you”, cancelar run.

### Fora (MVP)

- Observer GitHub/GitLab + roteamento automático de CI/review (Fatia D).
- Reviewer agent adversarial.
- Browser preview por worker.
- Mobile / cloud sandboxes.
- 38 harnesses além dos backends já suportados.
- Auto-merge sem confirmação (proibido).
- Drag-and-drop que force lane (status falso).

### Fatia D (backlog imediato pós-MVP)

- Poll/webhook de PR → `ciStatus` / `reviewStatus` → lanes `in_review` / `ready_to_merge`.
- CI fail / changes requested → novo Order no worker dono.
- Merge só via `needs_confirmation`.

---

## 3. Wireframe das colunas

```text
┌──────────────────────────────── Fleet — {projectName} ────────────────────────────────┐
│  [Ask] [Fleet]     Outcome: “Ship usage-based billing…”     Run: running · 3 workers │
├──────────────┬────────────────┬────────────────┬──────────────────┬───────────────────┤
│  Planned (n) │  Working (n)   │  Needs you (n) │  In review (n)*  │  Ready / Done (n) │
├──────────────┼────────────────┼────────────────┼──────────────────┼───────────────────┤
│ ┌──────────┐ │ ┌────────────┐ │ ┌────────────┐ │ ┌──────────────┐ │ ┌───────────────┐ │
│ │ Meter API│ │ │ Usage chart│ │ │ Invoice    │ │ │ (vazio MVP)  │ │ │ Docs update   │ │
│ │ branch   │ │ │ claude     │ │ │ needs_conf │ │ │              │ │ │ done          │ │
│ │ pending  │ │ │ editing… 2m│ │ │ “Postmark?”│ │ │              │ │ │               │ │
│ └──────────┘ │ └────────────┘ │ └────────────┘ │ └──────────────┘ │ └───────────────┘ │
└──────────────┴────────────────┴────────────────┴──────────────────┴───────────────────┘
 * In review / Ready to merge: colunas reservadas no MVP (sempre vazias ou espelho de Done
   até Fatia D). UI já desenha 5 colunas para não redesenhar depois.
```

### Card (mínimo)

| Campo | Fonte |
|---|---|
| Título da task | `WorkerCard.title` |
| Provider | `workSession.agentProvider` |
| Branch | `WorkerCard.branch` |
| Progresso / fase | último Order `executionState` / `agentProgress` |
| Badge de risco | se Order aberto com `highImpact` / `needs_confirmation` |
| Lane | **sempre calculada** (ver §5) |

### Interações

1. Card → foca Ask da `workSessionId` (mesma URL `?projeto=&sessao=`).
2. Banner no Fleet quando existe ≥1 card em `needs_you` (espelha inbox).
3. Confirmar / negar / adiar no card ou na Ask — mesmo contrato de Order.
4. “Cancelar run” → confirmação; cancela workers `planned`/`working`; não apaga worktree dirty sem confirmação extra.

---

## 4. Modelo de domínio

```ts
type FleetLane =
  | 'planned'
  | 'working'
  | 'needs_you'
  | 'in_review'      // reservado; Fatia D
  | 'ready_to_merge' // reservado; Fatia D
  | 'done';

type FleetRunStatus =
  | 'draft_plan'          // plano gerado, aguardando confirmação
  | 'needs_confirmation'  // alto impacto no spawn/cancel/merge do run
  | 'running'
  | 'paused'
  | 'cancelled'
  | 'completed'
  | 'error';

type FleetRun = {
  id: string;
  projectSlug: string;
  outcome: string;           // texto/voz original
  status: FleetRunStatus;
  planSummary: string | null;
  source: 'voice' | 'text' | 'device';
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  workerIds: string[];
};

type WorkerCard = {
  id: string;
  fleetRunId: string;
  workSessionId: string;     // FK → WorkSession existente
  projectSlug: string;
  title: string;
  sortOrder: number;
  branch: string;            // ex.: da/metering-api
  worktreePath: string;      // path absoluto do worktree
  baseBranch: string;        // ex.: main
  agentProvider: string;     // espelho da sessão
  prUrl: string | null;      // null no MVP
  ciStatus: 'unknown' | 'pending' | 'passing' | 'failing' | null;
  reviewStatus: 'none' | 'pending' | 'changes_requested' | 'approved' | null;
  /** Derivada — nunca persistir como fonte da verdade. */
  lane: FleetLane;
  lastOrderId: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
};
```

### Extensão de `WorkSession` (mínima)

```ts
// campos opcionais — Ask puro ignora
fleetRunId?: string | null;
worktreePath?: string | null;
workerCardId?: string | null;
```

---

## 5. Regras de lane (derivação)

Ordem de prioridade (primeira que casar vence):

1. Worker sem Order iniciado e run ainda spawnando → `planned`
2. Order `needs_confirmation` **ou** fase pedindo input **ou** (Fatia D: CI fail / changes requested) → `needs_you`
3. Fatia D: PR aberto + checks/review pendentes → `in_review`
4. Fatia D: checks ok + approved → `ready_to_merge`
5. Order `done` / `finished` sem PR loop → `done`
6. Order `running` / `accepted` / progresso ativo → `working`
7. Order `error` sem retry → `needs_you` (ação humana) **ou** `done` se run cancelado — MVP: `needs_you` com `errorNextStep`

**Inegociável:** mudar de lane **não** executa merge/push/delete. Alto impacto continua no fluxo de Order.

---

## 6. Contrato de API

Base: Nest em `:3001`. Persistência JSON em `DEV_ASSISTENT_DATA_DIR` (mesmo padrão de orders/sessions).

### Fleet runs

| Método | Path | Corpo / query | Resposta |
|---|---|---|---|
| `POST` | `/fleet/runs` | `{ projectSlug, outcome, source }` | `FleetRun` + `plan: { tasks: [{ title, suggestedProvider? }] }` com `status=draft_plan` |
| `GET` | `/fleet/runs?projectSlug=` | — | `FleetRun[]` |
| `GET` | `/fleet/runs/:id` | — | `FleetRun` + workers com `lane` |
| `POST` | `/fleet/runs/:id/confirm` | `{ confirm: true, selectedTaskIndexes?: number[] }` | cria worktrees + sessions + cards; `status=running` |
| `POST` | `/fleet/runs/:id/reject` | `{ reason?: string }` | `cancelled` |
| `POST` | `/fleet/runs/:id/cancel` | — | `needs_confirmation` se houver worktrees dirty / agents running; senão cancela |

### Board

| Método | Path | Resposta |
|---|---|---|
| `GET` | `/fleet/board?projectSlug=&runId?=` | `{ run, columns: Record<FleetLane, WorkerCard[]> }` |

Lanes sempre presentes (array vazio ok). `lane` recalculada a cada GET (e no push de eventos se existir).

### Workers

| Método | Path | Notas |
|---|---|---|
| `GET` | `/fleet/workers/:id` | card + last order resumido |
| `POST` | `/fleet/workers/:id/retry` | reusa `retryOrder` do último erro |
| `DELETE` | `/fleet/workers/:id` | remove card; cleanup worktree só se clean **ou** após confirmação |

### Worktree (interno / service)

```ts
// WorktreeService
createWorkerWorktree({ projectLocalPath, baseBranch, branchName }): Promise<{ worktreePath, branch }>
removeWorkerWorktree({ worktreePath, force?: boolean }): Promise<'removed' | 'dirty_needs_confirmation'>
```

- Branch naming: `da/<slug-task>` (slug ASCII, ≤40 chars).
- Nunca `force` sem Order/`needs_confirmation`.
- Agente executa com `cwd = worktreePath`.

### Orquestrador (Python)

Novo intent (ou extensão):

```json
{
  "intent": "fleet_plan",
  "confidence": 0.0,
  "projectSlug": "...",
  "outcome": "...",
  "tasks": [{ "title": "...", "rationale": "..." }],
  "needs_confirmation": true,
  "highImpact": false,
  "risk": "...",
  "reason": "Plano de frota — confirma spawn de N workers"
}
```

- Baixa confiança / outcome vago → `needs_confirmation` **sem** tasks executáveis.
- Confirmação do plano = `POST /fleet/runs/:id/confirm` (espelha ConfirmOrder).
- Pedidos “mostra o board” / “abre o que precisa de mim” → intents de UI (`fleet_focus`), sem side effect.

### Compatibilidade Ask

- `POST /orders` inalterado.
- Worker em execução cria Orders com `workSessionId` da sessão do card.
- Inbox (`GET /orders/inbox`) continua; Fleet só **agrupa visualmente** os mesmos bloqueios.

---

## 7. UI (desk)

| Peça | Comportamento |
|---|---|
| Toggle Ask \| Fleet | Persistir preferência em sessionStorage / settings local |
| Fleet vazio | CTA: “Descreva um outcome” (mic + texto) |
| Plano | Sheet/modal: lista de tasks editável (remover item) + Confirmar / Cancelar |
| Board | 5 colunas; scroll horizontal no mobile da janela |
| Card | título, provider chip, branch, timer/fase, badge Needs you |
| Deep link | `?projeto=&modo=fleet&run=` |

Não inventar design system novo: reusar tipografia/cores/chips da Ask.

---

## 8. Testes de aceite (MVP)

1. **Toggle:** Com projeto ativo, usuário troca Ask → Fleet e vê board (vazio ou run atual) sem perder o projeto selecionado.
2. **Plano + confirmação:** Fala/digita outcome claro → API retorna `draft_plan` com ≥2 tasks → **sem** worktree até `confirm` → após confirm, N cards em `planned`/`working`.
3. **Isolamento:** Dois workers do mesmo run têm `worktreePath` e `branch` distintos; `git status` no repo principal não mostra edits do worker A no worktree B.
4. **Needs you:** Worker com Order `needs_confirmation` aparece só na coluna Needs you; confirmar na Ask move o card para Working/Done conforme estado.
5. **Recusa do plano:** `reject` cancela run; zero worktrees criados.
6. **Cancel dirty:** Cancelar run com worktree dirty → `needs_confirmation`; sem “sim”, worktree permanece.
7. **Ask intacto:** Fluxo voz → pedido único na Ask continua igual (regressão).

### Bordas

- Outcome vazio / 1 palavra → `needs_confirmation` ou `error` legível; não spawna.
- Projeto sem `localPath` / não-git → erro acionável (“repo git necessário para Fleet”).
- Falha ao criar worktree (branch existe) → card `needs_you` com `errorNextStep`, demais workers seguem.

---

## 9. Fatias de implementação

| Fatia | Entrega | DoD parcial |
|---|---|---|
| **A — Board UI** | Toggle + `GET /fleet/board` stub (sessions → cards fake lane) | Aceite 1; colunas renderizam |
| **B — Worktree** | `WorktreeService` + cwd do agent no path | Aceite 3; testes unitários create/remove dirty |
| **C — Plan + spawn** | `POST /fleet/runs` + confirm + orch `fleet_plan` | Aceites 2, 4, 5, 6, 7 |
| **D — PR loop** | (pós-MVP) CI/review → lanes | Aceites próprios |

Ordem obrigatória: A → B → C. Não abrir D sem A–C aceitos.

---

## 10. Definição de pronto (DoD) — MVP (A+B+C)

- [ ] Testes da fatia (unit API worktree/lanes + aceite manual 1–7) ok
- [ ] Sem segredos no repo
- [ ] Gates de confirmação: plano, cancel dirty, merge/push futuros — respeitados
- [ ] 5 lentes revisadas (confiança, clareza, escopo, regressão Ask, dados locais)
- [ ] Docs: este brief marcado aprovado + nota em `PROJETO.md`
- [ ] Commit só se o usuário pedir

### Critério de “bom o suficiente”

Usuário consegue **um** outcome real no próprio monorepo (ex.: “separar X e Y em duas tarefas”), ver 2 workers no board, responder um Needs you, e voltar ao Ask sem quebrar o fluxo diário.

---

## 11. Instrução de implementação (Cadeia de Descrição)

**Contexto:** Dev Assistant — mesa Electron + desk Vite + Nest + orch Python; Ask/Orders/WorkSessions já existem.

**Objetivo:** entregar Fatia A (board) primeiro; em seguida B e C conforme este brief.

**Restrições:**

- Não substituir Ask; modo paralelo.
- Não auto-executar spawn sem `confirm`.
- Não force-delete worktree dirty.
- Não implementar PR/CI na primeira PR de código.
- Código/APIs em inglês; copy de UI em português.
- Seguir padrões Nest/Vitest e componentes da desk.

**Stack:** `apps/desk`, `apps/api`, `apps/orchestrator` (ou pasta Python existente), persistência JSON local.

**Testes:** listados na §8; pelo menos lane derivation + worktree dirty em Vitest.

**Formato de saída:** PR/commits pequenos por fatia A, B, C; atualizar este doc (status) ao fechar cada fatia.

---

## 12. Riscos

| Risco | Mitigação |
|---|---|
| Worktrees acumulam lixo em disco | Cleanup no cancel/complete + comando “limpar done” |
| Decomposição LLM ruim | Plano sempre editável antes do confirm; máx. N tasks (ex.: 6) |
| Confusão Ask vs Fleet | Toggle explícito + deep link `modo=` |
| Agent ignora cwd do worktree | Teste de integração: arquivo criado só no worktree |
| Escopo creep (PR loop) | Fatia D bloqueada até A–C aceitos |

---

## 13. Gate de aprovação

Para avançar à implementação da **Fatia A**, confirmar:

1. Escopo MVP (A–C) ok?  
2. Colunas com `in_review` / `ready_to_merge` reservadas (vazias) ok?  
3. Limite máx. de workers por run (sugestão: **6**)?  
4. Branch prefix `da/` ok ou prefere outro?

**Aguardando aprovação explícita antes de código.**
