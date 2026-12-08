# Roadmap de bets Dev Assistant

Baseado no levantamento de dores públicas de Orca ADE e T3 Code, este roadmap traduz os bets em fatias de produto executáveis, com foco em confiança operacional, governança e previsibilidade.

## Objetivo dos próximos ciclos

Entregar um fluxo mesa-first por voz que seja:
- seguro para ações de alto impacto;
- claro sobre o que o agente vai fazer;
- resiliente a falhas e retomada de sessão;
- transparente sobre dados coletados.

## Priorização (ordem recomendada)

1. Governança de confirmação (must-have)
2. Confiabilidade de sessão e erro (must-have)
3. Privacidade transparente (must-have)
4. Multi-projeto orientado a decisão (should-have)
5. Integrações reais + métricas públicas (should-have)

## Fatias por bet

## 1) Governança de confirmação como produto

### Fatia 1.1 - Tela de confirmação padronizada
- **Escopo:** Para toda ação de alto impacto (commit, push, merge, delete, deploy, remotes, secrets), mostrar confirmação com: ação, alvo, risco, impacto, botões "Confirmar" e "Cancelar".
- **Onde:** `apps/desk` (UI), `apps/api` (contrato de confirmação), orquestrador (classificação de risco).
- **Aceite:**
  - Sem confirmação explícita, ação não executa.
  - `needs_confirmation` é retornado com payload explicativo.
  - Log do motivo de bloqueio salvo em sessão.
- **Risco:** inconsistência de payload entre orquestrador e UI.

### Fatia 1.2 - Confirmação para ambiguidade/baixa confiança
- **Escopo:** quando intenção for ambígua, nunca autoexecutar; pedir desambiguação curta.
- **Aceite:**
  - Toda baixa confiança cai em `needs_confirmation`.
  - UI mostra "interpretei X, você quis Y?".
- **Risco:** limiar de confiança muito conservador gerar atrito.

### Fatia 1.3 - Auditoria de decisão
- **Escopo:** registrar decisão por pedido (quem aprovou, quando, contexto resumido).
- **Aceite:**
  - Histórico consultável por projeto.
  - Cada execução de alto impacto aponta para decisão anterior.

## 2) Confiabilidade de sessão e erro

### Fatia 2.1 - Máquina de estado explícita do pedido
- **Escopo:** formalizar estados (`accepted_stub`, `needs_confirmation`, `error`) + subestados transitórios (`processing`, `waiting_confirmation`, `retrying`).
- **Aceite:**
  - Toda transição válida e rastreável.
  - Sem "travamento silencioso" no front.

### Fatia 2.2 - Retry idempotente
- **Escopo:** retries seguros para falha transitória de orquestração/API.
- **Aceite:**
  - Repetir não duplica efeitos colaterais.
  - Erro final sempre orienta próximo passo.

### Fatia 2.3 - Retomada de sessão
- **Escopo:** após reinício do desktop/API, restaurar pedidos pendentes e contexto mínimo.
- **Aceite:**
  - Sessão reabre com fila de pendências correta.
  - Usuário pode retomar confirmação sem perda.

## 3) Privacidade transparente por design

### Fatia 3.1 - Coleta opt-in clara
- **Escopo:** primeira execução com escolha explícita de telemetria.
- **Aceite:**
  - Default sem coleta opcional até consentimento.
  - Texto simples: o que coleta, para quê, como desligar.

### Fatia 3.2 - Painel de privacidade
- **Escopo:** tela com status atual da coleta e toggle de opt-in/out.
- **Aceite:**
  - Mudança aplicada em tempo real.
  - Estado persistido em configuração local.

### Fatia 3.3 - Export de trilha de eventos
- **Escopo:** exportar eventos técnicos e decisões (sem segredo).
- **Aceite:**
  - Arquivo exportável para suporte/debug.
  - Máscara de campos sensíveis obrigatória.

## 4) Multi-projeto orientado a decisão

### Fatia 4.1 - Inbox de pendências por projeto
- **Escopo:** fila única com confirmações, erros e bloqueios agrupados por projeto.
- **Aceite:**
  - Ordenação por criticidade e tempo.
  - Ações rápidas: confirmar, negar, adiar.

### Fatia 4.2 - Contexto mínimo por projeto
- **Escopo:** mostrar no card do pedido: branch/alvo/ação de risco.
- **Aceite:**
  - Usuário decide sem abrir IDE.
  - Toda ação crítica exibe contexto antes de confirmar.

## 5) Integrações reais + métricas públicas

### Fatia 5.1 - Adaptador de execução real (piloto)
- **Escopo:** implementar 1 integração real com agente de código (via contrato estável de Order).
- **Aceite:**
  - Pedido sai de stub e executa fluxo controlado fim a fim.
  - Falhas retornam classificação clara (transitória, permissão, ambiguidade).

### Fatia 5.2 - Métricas de confiabilidade do produto
- **Escopo:** instrumentar dashboard interno com:
  - taxa de sucesso por tipo de pedido;
  - tempo mediano até resolução;
  - percentual que exigiu confirmação;
  - percentual de cancelamento do usuário.
- **Aceite:**
  - Métricas calculadas por período e projeto.
  - Sem dados sensíveis no painel.

## Plano de execução sugerido (4 ciclos)

- **Ciclo 1:** 1.1, 1.2, 2.1
- **Ciclo 2:** 2.2, 2.3, 3.1
- **Ciclo 3:** 3.2, 4.1, 4.2
- **Ciclo 4:** 3.3, 5.1, 5.2

## Critérios de sucesso (produto)

- 100% das ações de alto impacto passam por confirmação explícita.
- 0 execuções de alto impacto sem trilha de auditoria.
- Queda de pedidos "travados" sem feedback visível.
- Usuário resolve pendências críticas sem abrir IDE no fluxo principal.
- Política de coleta entendida em leitura única (texto curto e objetivo).

## O que não prometer ainda

- Paridade completa com IDE/ADE madura.
- Confiabilidade superior sem SLO publicado.
- "Zero coleta" se houver qualquer evento técnico ativo.
- Cobertura cross-platform total antes de matriz de suporte validada.
