# Backlog técnico por app

Este backlog deriva de `reports/Roadmap de bets Dev Assistant.md` e já está em ordem de implementação sugerida, priorizando risco de produto e dependências técnicas.

## Convenção de prioridade

- `P0`: bloqueia segurança/confiabilidade do fluxo principal
- `P1`: aumenta qualidade e operação no curto prazo
- `P2`: expansão de capacidade e posicionamento

## Ciclo 1 (P0) - Governança + estado explícito

## `apps/orchestrator` (Python)

- [ ] **P0-ORCH-01** Classificador de risco de ação
  - **Objetivo:** mapear intents para níveis (`low`, `medium`, `high`) com lista de ações de alto impacto.
  - **Arquivos alvo:** `apps/orchestrator/app/interpreter.py`, `apps/orchestrator/app/models.py`
  - **Pronto quando:** toda ação crítica retorna flag de confirmação obrigatória + motivo.

- [ ] **P0-ORCH-02** Gate de ambiguidade/baixa confiança
  - **Objetivo:** respostas ambíguas sempre retornam `needs_confirmation`.
  - **Arquivos alvo:** `apps/orchestrator/app/interpreter.py`
  - **Pronto quando:** confiança baixa nunca dispara execução direta.

- [ ] **P0-ORCH-03** Contrato de decisão para API
  - **Objetivo:** padronizar payload com `reason`, `risk`, `interpreted_action`, `alternatives`.
  - **Arquivos alvo:** `apps/orchestrator/app/models.py`, `apps/orchestrator/app/main.py`
  - **Pronto quando:** payload estável versionado e coberto por teste.

## `apps/api` (NestJS)

- [ ] **P0-API-01** Estado formal do pedido + subestados
  - **Objetivo:** introduzir subestados (`processing`, `waiting_confirmation`, `retrying`) sem quebrar os estados externos atuais.
  - **Arquivos alvo:** `apps/api/src/orders/order.types.ts`, `apps/api/src/orders/orders.service.ts`
  - **Pronto quando:** transições inválidas são bloqueadas e logadas.

- [ ] **P0-API-02** Endpoint de confirmação explícita
  - **Objetivo:** criar/ajustar endpoint para `confirm` e `deny` de pedidos pendentes.
  - **Arquivos alvo:** `apps/api/src/orders/orders.controller.ts`, `apps/api/src/orders/orders.service.ts`
  - **Pronto quando:** ação crítica só avança após confirmação explícita.

- [ ] **P0-API-03** Trilho de auditoria da decisão
  - **Objetivo:** persistir quem aprovou/negou, quando, contexto resumido e motivo.
  - **Arquivos alvo:** `apps/api/src/orders/orders.store.ts`, `apps/api/src/session/session.store.ts`
  - **Pronto quando:** cada execução crítica aponta para um registro de decisão.

## `apps/desk` (Vite + React)

- [ ] **P0-DESK-01** UI de confirmação padronizada
  - **Objetivo:** modal/cartão de confirmação com ação, alvo, risco, impacto e CTA claro.
  - **Arquivos alvo:** `apps/desk/src/components/ConfirmDialog.tsx`, `apps/desk/src/ask/order-status-ui.tsx`
  - **Pronto quando:** toda ação `needs_confirmation` bloqueia execução automática na UI.

- [ ] **P0-DESK-02** Desambiguação curta
  - **Objetivo:** renderizar pergunta "interpretei X, você quis Y?" quando houver ambiguidade.
  - **Arquivos alvo:** `apps/desk/src/ask/page.tsx`, `apps/desk/src/lib/api.ts`
  - **Pronto quando:** usuário consegue confirmar uma opção sem sair do fluxo da mesa.

- [ ] **P0-DESK-03** Timeline de status sem silêncio
  - **Objetivo:** exibir subestados e erros intermediários sem "travamento visual".
  - **Arquivos alvo:** `apps/desk/src/ask/order-status-ui.tsx`, `apps/desk/src/ask/loading-ui.tsx`
  - **Pronto quando:** não há período sem feedback enquanto pedido está ativo.

## `apps/desktop` (Electron host)

- [ ] **P0-HOST-01** Eventos locais de confirmação/auditoria
  - **Objetivo:** garantir propagação de eventos de confirmação para UI/API com fallback em reconexão.
  - **Arquivos alvo:** `apps/desktop/main.cjs`, `apps/desktop/preload.cjs`
  - **Pronto quando:** reinício do host não perde pendência de confirmação.

---

## Ciclo 2 (P0/P1) - Resiliência + privacidade opt-in

## `apps/api`

- [ ] **P1-API-04** Retry idempotente em falhas transitórias
  - **Objetivo:** implementar chave idempotente por pedido/etapa.
  - **Arquivos alvo:** `apps/api/src/orders/orders.service.ts`, `apps/api/src/orders/orders.store.ts`
  - **Pronto quando:** retries não duplicam efeitos colaterais.

- [ ] **P1-API-05** Classificação de erro acionável
  - **Objetivo:** normalizar erro para `transient`, `permission`, `ambiguity`, `fatal`.
  - **Arquivos alvo:** `apps/api/src/agent/backend.ts`, `apps/api/src/orders/orders.service.ts`
  - **Pronto quando:** frontend sempre recebe "próximo passo" consumível.

- [ ] **P0-API-06** Persistência de consentimento de telemetria
  - **Objetivo:** armazenar escolha de opt-in/out por sessão/instalação.
  - **Arquivos alvo:** `apps/api/src/session/session.types.ts`, `apps/api/src/session/session.store.ts`
  - **Pronto quando:** default é sem coleta opcional até consentimento explícito.

## `apps/desk`

- [ ] **P0-DESK-04** Primeira execução com consentimento claro
  - **Objetivo:** diálogo inicial de telemetria com linguagem simples.
  - **Arquivos alvo:** `apps/desk/src/ask/page.tsx`, `apps/desk/src/lib/api.ts`
  - **Pronto quando:** usuário escolhe aceitar ou recusar antes de qualquer coleta opcional.

- [ ] **P1-DESK-05** Mensagem de erro orientada à ação
  - **Objetivo:** cada erro mostra causa resumida e ação sugerida.
  - **Arquivos alvo:** `apps/desk/src/ask/order-status-ui.tsx`
  - **Pronto quando:** não existe erro bruto sem orientação para usuário.

## `apps/desktop`

- [ ] **P1-HOST-02** Retomada de sessão no boot
  - **Objetivo:** restaurar pendências ao reabrir desktop/app.
  - **Arquivos alvo:** `apps/desktop/main.cjs`
  - **Pronto quando:** fila pendente volta íntegra após restart.

## `apps/orchestrator`

- [ ] **P1-ORCH-04** Heurística de confiança calibrável
  - **Objetivo:** parametrizar threshold para reduzir falso positivo de ambiguidade.
  - **Arquivos alvo:** `apps/orchestrator/app/interpreter.py`
  - **Pronto quando:** limiar configurável sem alteração de código.

---

## Ciclo 3 (P1) - Privacidade operacional + multi-projeto

## `apps/desk`

- [ ] **P1-DESK-06** Painel de privacidade
  - **Objetivo:** tela com status atual de coleta e toggle opt-in/out.
  - **Arquivos alvo:** `apps/desk/src/ask/page.tsx` (ou seção dedicada), `apps/desk/src/lib/api.ts`
  - **Pronto quando:** mudança reflete imediatamente e persiste.

- [ ] **P1-DESK-07** Inbox de pendências por projeto
  - **Objetivo:** listar confirmações, bloqueios e erros agrupados por projeto.
  - **Arquivos alvo:** `apps/desk/src/ask/project-picker.tsx`, `apps/desk/src/ask/order-status-ui.tsx`
  - **Pronto quando:** usuário executa confirmar/negar/adiar sem abrir IDE.

- [ ] **P1-DESK-08** Card com contexto mínimo de decisão
  - **Objetivo:** exibir branch, alvo e tipo de risco no card de aprovação.
  - **Arquivos alvo:** `apps/desk/src/ask/order-status-ui.tsx`
  - **Pronto quando:** decisão possível com contexto suficiente no próprio desk.

## `apps/api`

- [ ] **P1-API-07** API de inbox priorizada
  - **Objetivo:** endpoint de pendências com ordenação por criticidade e tempo.
  - **Arquivos alvo:** `apps/api/src/orders/orders.controller.ts`, `apps/api/src/orders/orders.service.ts`
  - **Pronto quando:** desk recebe fila já ordenada por prioridade.

- [ ] **P1-API-08** Modelo de atraso/adiamento
  - **Objetivo:** suportar ação "adiar" com prazo e reason code.
  - **Arquivos alvo:** `apps/api/src/orders/order.types.ts`, `apps/api/src/orders/orders.store.ts`
  - **Pronto quando:** pedido adiado retorna para fila no tempo correto.

---

## Ciclo 4 (P2) - Integração real + métricas

## `apps/api`

- [ ] **P2-API-09** Adaptador piloto de execução real
  - **Objetivo:** tirar um fluxo do stub para execução real controlada via backend.
  - **Arquivos alvo:** `apps/api/src/agent/backends/*.ts`, `apps/api/src/agent/registry.ts` (ou equivalente)
  - **Pronto quando:** pedido real executa ponta a ponta com status e erro normalizado.

- [ ] **P2-API-10** Instrumentação de métricas de confiabilidade
  - **Objetivo:** registrar sucesso, tempo de resolução, confirmação exigida, cancelamento.
  - **Arquivos alvo:** `apps/api/src/orders/orders.service.ts`, `apps/api/src/orders/orders.store.ts`
  - **Pronto quando:** série histórica disponível por projeto e período.

## `apps/desk`

- [ ] **P2-DESK-09** Dashboard interno de confiabilidade
  - **Objetivo:** visualizar métricas essenciais sem dados sensíveis.
  - **Arquivos alvo:** `apps/desk/src/ask/account-usage-panel.tsx` (ou novo painel dedicado)
  - **Pronto quando:** time enxerga baseline por tipo de pedido.

## `apps/orchestrator`

- [ ] **P2-ORCH-05** Taxonomia de falhas de interpretação
  - **Objetivo:** padronizar códigos de erro da interpretação para medir qualidade de intenção.
  - **Arquivos alvo:** `apps/orchestrator/app/models.py`, `apps/orchestrator/app/main.py`
  - **Pronto quando:** API consegue diferenciar claramente erro de intenção vs execução.

---

## Dependências críticas

- `P0-ORCH-03` e `P0-API-02` devem sair antes de `P0-DESK-01` finalizar.
- `P0-API-01` deve preceder `P0-DESK-03` (subestados no front dependem do backend).
- `P0-API-06` deve preceder `P0-DESK-04` (consentimento precisa persistir).
- `P2-API-10` deve nascer junto com `P2-API-09` para evitar feature sem medição.

## Definição de pronto global (DoD técnico)

- Testes de unidade dos fluxos novos em cada app.
- Teste de integração mínimo: `needs_confirmation` ponta a ponta (orchestrator -> api -> desk).
- Nenhuma ação de alto impacto executa sem confirmação explícita.
- Logs de auditoria sem segredo/token em texto aberto.
- Erros do fluxo sempre com próximo passo claro para usuário.

## Sugestão de quebra em issues

- Criar 1 issue por item `P0-*` e agrupar por ciclo em milestone.
- Para `P1/P2`, criar issue-mãe por bet e subtarefas por app.
- Adicionar label fixa: `risk-control`, `session-reliability`, `privacy`, `multi-project`, `real-integration`, `metrics`.
