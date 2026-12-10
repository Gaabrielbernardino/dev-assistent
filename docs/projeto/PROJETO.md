# Dev Assistant (assistente de mesa por voz)

**Etapa atual:** 7 Produção — instalador Windows (beta, sem Authenticode)
**Última atualização:** 2026-12-10

## Progresso
- [x] 0 Concepção
- [x] 1 Definição
- [x] 2 Regras
- [x] 3 Pensamento
- [x] 4 Negócio
- [ ] 5 Implementação
- [ ] 6 Testes
- [ ] 7 Produção
- [ ] 8 Pós-lançamento

## Fatias (Etapa 5)
- [x] 1 Skeleton monorepo (aceito 2026-12-06)
- [x] 2 Projects API + UI (aceito 2026-12-06)
- [x] 3 Orchestrator intent (aceito 2026-12-06)
- [x] 4 Orders API + confirmação (aceito 2026-12-06)
- [x] 5 Ask UI com voz (aceito 2026-12-06)
- [ ] 6 Landing _(adiada 2026-12-08 — priorizar bets dos relatos Orca/T3)_
- [x] Ciclo 1 Orca/T3 — contrato `needs_confirmation` + desambiguação + `executionState` (2026-12-08)
- [x] Ciclo 2 Orca/T3 — erros acionáveis + retry idempotente + retomada + telemetria opt-in (2026-12-08)
- [x] Ciclo 3 Orca/T3 — painel privacidade + inbox multi-projeto + contexto de decisão (2026-12-08)
- [x] Ciclo 4 Orca/T3 — export auditoria + métricas + taxonomia interpretação + piloto medido (2026-12-08)

## Decisões (data, decisão, motivo)
- 2026-12-10: Onboarding de 1ª execução na mesa (`apps/desk`): splash com logo → verificação sequencial dos agent CLIs (com configurar) → escolher/clonar/abrir repo; **Pular** em todas as etapas grava `desk.onboarding.completed` e entra no Ask.
- 2026-12-10: Modo **Trail / Trilha** removido da mesa (pausado para redesenho). Histórico: `docs/projeto/06-trail.md`. Brief Fleet/Kanban: `docs/projeto/06-fleet-kanban.md`.
- 2026-12-06: Nome provisório "Dev Assistant"; controlador por voz de agentes em vários projetos.
- 2026-12-06: 1º ciclo = interface + voz; hardware (robô tipo Eilik) depois.
- 2026-12-06: Stack = Python + NestJS + Next.js; monorepo; stub de execução de agente.
- 2026-12-06: Confirmação em dúvida/baixo entendimento e em alto impacto.
- 2026-12-06: Etapas 0–4 aprovadas; início da implementação na fatia 1.
- 2026-12-06: Sessões paralelas por projeto (abas); cada sessão tem seu `cursorAgentId`; Desfazer só o último `done` daquela sessão.
- 2026-12-06: Próximos passos do agente (`followUps` estruturados) viram botões na Ask e abrem novo pedido na mesma sessão; alto impacto segue o gate de confirmação.
- 2026-12-06: Execução Cursor faz stream de progresso (`agentProgress`) + alertas de demora/silêncio na Ask; timer usa `executionStartedAt`.
- 2026-12-06: Contexto explícito por aba — URL `?projeto=&sessao=` + `POST/GET /orders` com `projectSlug`/`workSessionId`; sessão global só como fallback/último foco.
- 2026-12-06: Seletor de modelo Cursor na mesa (Auto/`auto-smart` + optimize_for, ou modelo fixo via `Cursor.models.list()`); preferência em `session.modelSelection`.
- 2026-12-06: Travamentos em execução — causa principal era backpressure do stream (gravação de `orders.json` a cada tool_call). Progresso agora é debounce + `wait()` em paralelo ao stream; sessão Cursor muito longa também deixa o agente lento (criar nova aba de sessão renova o contexto).
- 2026-12-06: Sem `Agent.resume` por padrão — cada pedido faz `Agent.create` + `priorSummaries` (resume inchava 200k+ tokens e travava em `edit`). Uso do run (modelo/tokens/custo) em `order.agentUsage`.
- 2026-12-06: Hang em `edit` é bug do `@cursor/sdk` (toolCallCompleted descartado após stall interno). Watchdog aborta o run após ~90s sem sinal de stream (`CURSOR_STALL_ABORT_MS`).
- 2026-12-06: Multi-provider — interface `AgentBackend` (`run`/`cancel`); Cursor + Stub; registry via `AGENT_PROVIDER` ou `project.agentProvider`; `GET /agent/backends` e `/agent/models?provider=`. Sessão: `providerSessionId` (+ `cursorAgentId` espelhado).
- 2026-12-06: Backends CLI headless — Antigravity (`agy -p`), Claude Code (`claude -p`), Codex (`codex exec`); helper `cli-process.ts`; bins/flags via env (`AGY_BIN`, `CLAUDE_CODE_*`, `CODEX_*`).
- 2026-12-06: Mesa escolhe executor (`session.agentProvider` + `ProviderPicker`); `GET /agent/backends` traz ready/installSteps; pedido falha cedo com guia se CLI ausente.
- 2026-12-06: Config unificada por agente — `authMode` apiKey|cli|none; `PUT /agent/backends/:id/config` (key mascarada / binPath) em `provider-config.json`; Claude/Codex/Antigravity com ready-check de PATH+caminhos comuns.
- 2026-12-07: Chip de projeto na Ask (estilo ModelPicker) — lista cadastrados + adicionar/remover inline; voz por alias segue. Rota `/app/projects` removida. Seletor nativo de pasta (`pickDirectory` / bridge) só no app instalável Windows/macOS; web não finge Explorer com path confiável.
- 2026-12-07: Chip de branch na Ask — `GET/PUT /session/branches|branch` lista locais+remotas (`git for-each-ref` / fetch opcional) e faz `git checkout` (tracking se só remota); recusa com working tree sujo.
- 2026-12-07: Painel Terminal git na Ask (chip `git`) — `POST /session/git` via `execFile` no repo do projeto ativo; atalhos + input livre de subcomandos git (sem confirmação de UI nesta fatia); PTY/nativo depois.
- 2026-12-07: Chip Tools na Ask — `GET /session/tooling` lista MCPs/skills do `localPath` e também do usuário (`~/.cursor/mcp.json`, `~/.cursor/skills`, `~/.agents/skills`) com badge projeto|usuário; sem secrets/env.
- 2026-12-08: Shell Electron (`apps/desktop`) — main sobe API (`dist`, sem `--watch`) + orchestrator (sem `--reload`) + mesa Vite; preload `deskAssistant.pickDirectory`; dados em `userData` via `DEV_ASSISTENT_DATA_DIR`.
- 2026-12-08: Reclaim de pedidos `running` no boot da API (`OrdersService.onModuleInit`) — evita “Em execução” eterno após restart/`nest --watch`; mensagem explícita de interrupção por restart.
- 2026-12-08: Separação landing × mesa — `apps/web` = Next só landing; `apps/desk` = Vite+React (Ask); Electron carrega Vite `:5173` (dev) ou `desk/dist` (prod). CTAs da landing apontam para o app desktop.
- 2026-12-08: Commit/push (e “subir/sobe/suba”) após confirmação rodam **git direto na mesa** (`direct-git.ts`), sem Claude/Codex — evita explore/vitest eternos. Prompt do agente reforça “não rode test suite sem pedido”.
- 2026-12-08: Mensagem de commit — usuário/agente define na fala (`mensagem: …` / aspas) ou edita no popup de confirmação; git local usa `order.commitMessage`.
- 2026-12-08: **Landing (fatia 6) adiada** — focar melhorias alinhadas aos relatos Orca ADE / T3 Code: governança de confirmação, confiabilidade de sessão/erro, privacidade opt-in; ver `reports/Roadmap de bets Dev Assistant.md` e `reports/Backlog técnico por app.md`.
- 2026-12-08: **Ciclo 1 Orca/T3 fechado** — payload estável `risk`/`reason`/`interpretedAction`/`alternatives`/`highImpact`; UI “Interpretei X — quis Y?” (desk + popup nativo); `ConfirmOrderDto.selectedAlternative`; `executionState` com transições validadas + banner de phase na mesa (sem silêncio). Próximo: Ciclo 2 (privacidade opt-in / Bet T3).
- 2026-12-08: **Ciclo 2 Orca/T3 fechado** — `errorClass`/`errorNextStep` em falhas; retry idempotente (`retriedFromOrderId`); `GET /orders?status=needs_confirmation` + notificação de retomada no desktop/mesa; telemetria opt-in (`telemetryConsent`/`telemetryEnabled`, default off) com diálogo na 1ª execução; `ORCH_CONFIDENCE_THRESHOLD` calibrável. Próximo: Ciclo 3 (painel privacidade + inbox multi-projeto).
- 2026-12-08: **Ciclo 3 Orca/T3 fechado** — painel de privacidade com status/listas; `GET /orders/inbox` priorizado por projeto; `POST /orders/:id/defer`; inbox na mesa com confirmar/negar/adiar/retry; card de decisão com branch/alvo/risco (`gitBranch` no Order). Próximo: Ciclo 4 (export de eventos + métricas / integração piloto).
- 2026-12-08: **Ciclo 4 Orca/T3 fechado** — `GET /orders/export/audit-trail` (JSON mascarado); `GET /orders/metrics/reliability` + painel em Configurações → Confiabilidade; `interpretationErrorCode` no orquestrador; fatia 5.1 tratada como **piloto medido** sobre backends reais já existentes (Cursor/CLI/local — stub removido). Roadmap Orca/T3 dos 4 ciclos concluído.
- 2026-12-08: **Produção desktop (1º corte Windows)** — monorepo preservado; landing (`apps/web`) fora do instalador; Electron embute mesa (`desk/dist`) + API Nest + orquestrador PyInstaller; SemVer unificado (`version:sync`, tag `vX.Y.Z`); `npm run build:desktop` → NSIS `Dev-Assistant-Setup-X.Y.Z.exe`; CI em tag `v*`; **sem Authenticode** neste beta (SmartScreen esperado). Mac/Linux + signing = backlog do corte público.


## Etapa 7 — Produção (desktop)

### Arquitetura do artefato
- **Instalável:** um app Electron (`apps/desktop`) com `extraResources`: `desk/`, `api/`, `orchestrator/`.
- **Landing:** deploy web à parte (`apps/web`) — zero acoplamento com o instalador.
- **Dados locais:** `app.getPath('userData')/data` via `DEV_ASSISTENT_DATA_DIR`.
- **CLIs de agentes** (Cursor/Claude/git): dependência da máquina do usuário; não vão no instalador.

### Versionamento
- Fonte da verdade: `package.json` da raiz (SemVer `MAJOR.MINOR.PATCH`).
- `npm run version:sync` propaga para `desktop`/`desk`/`api`/`web`.
- `npm run version:tag` cria tag anotada `vX.Y.Z` (push manual).
- UI: Configurações → Geral lê `app.getVersion()` via bridge.

### Build local
```bash
npm run build:desktop
# = version:sync + build api + build desk + PyInstaller orch + prepare resources + electron-builder NSIS
```
Artefato: `apps/desktop/release/Dev-Assistant-Setup-X.Y.Z.exe`.

### DoD do 1º corte (Windows beta)
- [x] `npm run build:desktop` gera instalador local (pipeline + CI).
- [x] Paths packaged (`app.isPackaged` + `process.resourcesPath`); mesa via `loadFile` obrigatório.
- [x] Instalação sem clone do monorepo; API + orch embutidos.
- [x] Versão SemVer unificada + changelog + tag workflow.
- [x] Landing **não** entra no instalador.
- [x] Documentado: SmartScreen sem Authenticode; Mac/Linux e signing no backlog.

### Backlog pós-piloto
- **Authenticode** (corte público Win): certificado OV/EV + `signtool` no CI (`WINDOWS_CERT_*`); timestamp; validar SmartScreen em máquina limpa.
- **macOS:** `dmg` + notarização Apple.
- **Linux:** AppImage (e opcional deb); cuidado com PATH de CLIs.

## Riscos e etapas puladas (com confirmação do usuário)
- STT/mic: fallback texto (T8).
- Stub de agente aceitável no ciclo atual.
- Hardware fora do ciclo de interface.

## Artefatos
- Builder Brief: docs/projeto/00-brief.md (aprovado)
- Problem Brief e testes: docs/projeto/01-definicao.md (aprovado)
- Regras: docs/projeto/02-regras.md + AGENTS.md (aprovado)
- Pensamento: docs/projeto/03-pensamento.md (aprovado)
- Negócio: docs/projeto/04-negocio.md (aprovado)
- Trail/Trilha (removido/pausado): docs/projeto/06-trail.md
- Fleet/Kanban (superseded): docs/projeto/06-fleet-kanban.md
