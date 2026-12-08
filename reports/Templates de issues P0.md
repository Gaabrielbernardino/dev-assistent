# Templates de issues P0

Baseado em `reports/Backlog técnico por app.md`.
Objetivo: facilitar criação rápida de issues no board, mantendo padrão de escopo, aceite e validação.

---

## Issue P0-ORCH-01 - Classificador de risco de ação

**Título:** `[P0][orchestrator] Classificar risco de ação e marcar alto impacto`

**Contexto**
Precisamos classificar intents em níveis de risco para garantir bloqueio obrigatório de ações críticas antes da execução.

**Escopo**
- Mapear ações para `low|medium|high`.
- Tratar como alto impacto: commit, push, force push, merge, delete, deploy, remotes, secrets e destrutivas.
- Retornar flag de confirmação obrigatória + motivo.

**Critérios de aceite**
- [ ] Toda ação de alto impacto retorna `needs_confirmation`.
- [ ] Payload inclui `risk` e `reason`.
- [ ] Ações não críticas continuam fluxo normal.

**Checklist técnico**
- [ ] Atualizar `apps/orchestrator/app/interpreter.py`.
- [ ] Atualizar/ajustar modelos em `apps/orchestrator/app/models.py`.
- [ ] Cobrir casos de classificação com testes em `apps/orchestrator/tests/`.

**Validação**
- [ ] Teste unitário: cada ação crítica cai em `high`.
- [ ] Teste negativo: ação de baixo risco não cai em gate.

---

## Issue P0-ORCH-02 - Gate de ambiguidade e baixa confiança

**Título:** `[P0][orchestrator] Bloquear autoexecução em baixa confiança/ambiguidade`

**Contexto**
Quando a intenção for ambígua, o sistema deve pedir confirmação ao usuário e nunca executar automaticamente.

**Escopo**
- Identificar baixa confiança/ambiguidade.
- Forçar retorno `needs_confirmation`.
- Incluir alternativas de interpretação no payload.

**Critérios de aceite**
- [ ] Nenhuma intenção ambígua é autoexecutada.
- [ ] Payload inclui interpretação principal + alternativas.
- [ ] Mensagem para UI é curta e acionável.

**Checklist técnico**
- [ ] Ajustar lógica em `apps/orchestrator/app/interpreter.py`.
- [ ] Validar contrato em `apps/orchestrator/app/models.py`.
- [ ] Adicionar testes em `apps/orchestrator/tests/test_interpreter.py`.

**Validação**
- [ ] Cenário ambíguo retorna `needs_confirmation`.
- [ ] Cenário claro mantém execução normal.

---

## Issue P0-ORCH-03 - Contrato de decisão para API

**Título:** `[P0][orchestrator] Padronizar payload de decisão (risk/reason/alternatives)`

**Contexto**
API e desk precisam de um payload estável para renderizar confirmação e trilha de decisão sem inconsistências.

**Escopo**
- Definir contrato com campos mínimos:
  - `risk`
  - `reason`
  - `interpreted_action`
  - `alternatives`
- Versionar contrato se necessário.

**Critérios de aceite**
- [ ] Payload estável e documentado.
- [ ] API consome sem fallback ad hoc.
- [ ] Testes garantem compatibilidade.

**Checklist técnico**
- [ ] Atualizar `apps/orchestrator/app/models.py`.
- [ ] Ajustar resposta em `apps/orchestrator/app/main.py`.
- [ ] Adicionar testes de contrato em `apps/orchestrator/tests/`.

**Validação**
- [ ] Snapshot/contrato de resposta passa em CI.
- [ ] API recebe todos campos obrigatórios.

---

## Issue P0-API-01 - Estado formal + subestados do pedido

**Título:** `[P0][api] Formalizar máquina de estados de pedidos com subestados`

**Contexto**
Precisamos evitar estados implícitos e garantir transições rastreáveis para eliminar "travamento silencioso".

**Escopo**
- Manter estados externos atuais: `accepted_stub | needs_confirmation | error`.
- Adicionar subestados internos: `processing | waiting_confirmation | retrying`.
- Bloquear transições inválidas.

**Critérios de aceite**
- [ ] Toda transição passa por validação.
- [ ] Transição inválida gera erro e log estruturado.
- [ ] Desk recebe estado consistente durante todo o ciclo.

**Checklist técnico**
- [ ] Atualizar tipos em `apps/api/src/orders/order.types.ts`.
- [ ] Implementar validação em `apps/api/src/orders/orders.service.ts`.
- [ ] Cobrir fluxo em `apps/api/src/orders/orders.service.spec.ts`.

**Validação**
- [ ] Testes de transição válida/inválida.
- [ ] Sem regressão em endpoints de pedidos.

---

## Issue P0-API-02 - Endpoint de confirmar/negar pedido

**Título:** `[P0][api] Implementar confirmação explícita (confirm/deny) para pedidos críticos`

**Contexto**
Ação de alto impacto só pode avançar com confirmação explícita do usuário.

**Escopo**
- Expor endpoint(s) para confirmar e negar pedidos pendentes.
- Garantir idempotência básica da confirmação.
- Persistir decisão no pedido.

**Critérios de aceite**
- [ ] Sem confirmação, pedido crítico não executa.
- [ ] `confirm` avança fluxo; `deny` encerra com status apropriado.
- [ ] Repetição da mesma confirmação não duplica efeito.

**Checklist técnico**
- [ ] Atualizar `apps/api/src/orders/orders.controller.ts`.
- [ ] Atualizar `apps/api/src/orders/orders.service.ts`.
- [ ] Cobrir casos em `apps/api/src/orders/orders.service.spec.ts`.

**Validação**
- [ ] Teste integração: `needs_confirmation` -> `confirm` -> execução.
- [ ] Teste integração: `needs_confirmation` -> `deny` -> bloqueio final.

---

## Issue P0-API-03 - Trilho de auditoria de decisão

**Título:** `[P0][api] Persistir auditoria de decisões de alto impacto`

**Contexto**
Toda ação crítica precisa trilha auditável (quem aprovou, quando e por quê).

**Escopo**
- Persistir metadados de decisão:
  - ator
  - timestamp
  - resumo da ação
  - risco/motivo
- Vincular auditoria ao pedido executado.

**Critérios de aceite**
- [ ] 100% das ações críticas possuem registro de auditoria.
- [ ] Registro é consultável por projeto.
- [ ] Sem segredos/token em texto aberto.

**Checklist técnico**
- [ ] Ajustar `apps/api/src/orders/orders.store.ts`.
- [ ] Ajustar `apps/api/src/session/session.store.ts` (se aplicável).
- [ ] Criar testes de persistência/consulta.

**Validação**
- [ ] Consulta retorna histórico completo de decisão.
- [ ] Inspeção de dados confirma ausência de segredo sensível.

---

## Issue P0-DESK-01 - UI de confirmação padronizada

**Título:** `[P0][desk] Criar UI padrão de confirmação para ações críticas`

**Contexto**
O usuário precisa entender claramente o que será executado antes de aprovar.

**Escopo**
- Modal/cartão com:
  - ação
  - alvo
  - risco/impacto
  - botões Confirmar/Cancelar
- Integrar com endpoint de `confirm/deny`.

**Critérios de aceite**
- [ ] Toda resposta `needs_confirmation` abre UI de confirmação.
- [ ] Ação não dispara sem clique explícito.
- [ ] Mensagem é curta e compreensível.

**Checklist técnico**
- [ ] Evoluir `apps/desk/src/components/ConfirmDialog.tsx`.
- [ ] Integrar em `apps/desk/src/ask/order-status-ui.tsx`.
- [ ] Ajustar cliente em `apps/desk/src/lib/api.ts`.

**Validação**
- [ ] Fluxo E2E manual: receber pedido crítico, confirmar, observar avanço.
- [ ] Fluxo E2E manual: negar, observar bloqueio final.

---

## Issue P0-DESK-02 - UX de desambiguação curta

**Título:** `[P0][desk] Exibir desambiguação “interpretei X, você quis Y?”`

**Contexto**
Ambiguidade deve virar interação rápida, sem quebrar o fluxo principal da mesa.

**Escopo**
- Renderizar interpretações alternativas vindas do orchestrator.
- Permitir seleção e reenvio com um clique.

**Critérios de aceite**
- [ ] Ambiguidade aparece de forma clara no fluxo.
- [ ] Usuário resolve em até uma interação adicional.
- [ ] Sem redirecionar para IDE.

**Checklist técnico**
- [ ] Ajustar `apps/desk/src/ask/page.tsx`.
- [ ] Ajustar parsing de payload em `apps/desk/src/lib/api.ts`.

**Validação**
- [ ] Cenário ambíguo resolvido no desk sem perda de contexto.

---

## Issue P0-DESK-03 - Timeline de status sem silêncio

**Título:** `[P0][desk] Exibir subestados e erros intermediários em tempo real`

**Contexto**
Usuário não pode ficar sem feedback durante processamento.

**Escopo**
- Exibir `processing`, `waiting_confirmation`, `retrying`.
- Exibir erro orientado à ação.

**Critérios de aceite**
- [ ] Sempre existe estado visível enquanto pedido está ativo.
- [ ] Erro apresenta próximo passo claro.
- [ ] Sem “congelamento visual” em transições.

**Checklist técnico**
- [ ] Atualizar `apps/desk/src/ask/order-status-ui.tsx`.
- [ ] Atualizar `apps/desk/src/ask/loading-ui.tsx`.

**Validação**
- [ ] Teste manual com falha transitória mostra `retrying`.
- [ ] Teste manual com pedido aguardando confirmação mostra `waiting_confirmation`.

---

## Issue P0-HOST-01 - Propagação de eventos no host

**Título:** `[P0][desktop] Garantir propagação de eventos de confirmação e reconexão`

**Contexto**
O host Electron deve manter continuidade de eventos entre API e desk, inclusive em reconexão.

**Escopo**
- Encaminhar corretamente eventos de confirmação.
- Rehidratar pendências após reconexão/reload do desk.

**Critérios de aceite**
- [ ] Reinício do host não perde pendências críticas.
- [ ] Desk volta com estado coerente após reconectar.

**Checklist técnico**
- [ ] Ajustar `apps/desktop/main.cjs`.
- [ ] Ajustar `apps/desktop/preload.cjs`.

**Validação**
- [ ] Cenário de restart durante `waiting_confirmation` recupera pedido no desk.

---

## Template base (para novos P0)

**Título:** `[P0][<app>] <ação objetiva>`

**Contexto**
<por que isso importa para confiança/segurança do fluxo>

**Escopo**
- <item 1>
- <item 2>

**Critérios de aceite**
- [ ] <resultado observável 1>
- [ ] <resultado observável 2>

**Checklist técnico**
- [ ] Arquivos alvo: `<path1>`, `<path2>`
- [ ] Testes de unidade
- [ ] Teste de integração ponta a ponta

**Validação**
- [ ] <cenário feliz>
- [ ] <cenário de falha>
