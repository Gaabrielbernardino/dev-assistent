# AGENTS.md — Dev Assistant

Controlador de mesa (UI) que **dirige** agentes de código em vários projetos. O usuário não deve precisar abrir IDE para o fluxo principal. **Voz pausada** — solicitação por texto na interface enquanto o modelo de negócio/voz é reavaliado.

Memória do projeto: `docs/projeto/PROJETO.md`. Regras completas: `docs/projeto/02-regras.md`.

## Stack

- **Desktop:** Electron (`apps/desktop`) — shell + mesa Vite (`apps/desktop/desk`); bridge `deskAssistant.pickDirectory`
- **API:** NestJS + TypeScript — projetos, solicitações, confirmações
- **Orquestração:** Python (`apps/orchestrator`) — intenção, confiança, gates
- Landing de marketing fora deste monorepo (repo/site separado)
- Docs de produto em português; código/APIs em inglês
- App: `npm run desktop` / `npm run dev:desktop`

## Confirmação (inegociável)

- Dúvida / baixa confiança / ambiguidade → `needs_confirmation`; não executar.
- Alto impacto em **duas camadas**: (1) operação irreversível na frase (`commit`/`push`/merge/delete/deploy/secrets) → confirma **antes** de executar; (2) diff pós-agente grande/sensível → confirma para **manter** (`high_impact_diff_gate`); recusar desfaz. Tamanho da alteração **não** se infere só da frase.
- Só avança após confirmação explícita; “não”/silêncio = não executa.
- _(Aprovado, a implementar na fatia B10 — ainda não existe no código)_ Alto impacto contíguo (mesmo projeto/branch) pode ser **um** aceite que lista cada ação; recusa cancela o grupo.
- _(Aprovado, a implementar nas fatias B2/B5/B10)_ Plano confirmado (Modo Construir) autoriza só passos não-alto-impacto; roteamento de agente nunca pede aceite.

## DoD de fatia

Testes da fatia ok · sem segredos no repo · gates de confirmação respeitados · 5 lentes revisadas · commit só se o usuário pedir.

## A IA de build pode / não pode

- **Pode:** implementar fatias, testes, UI; atualizar `docs/projeto/`; propor spec.
- **Não pode sozinha:** commit/push; pular etapas do brief; expandir escopo; fingir que stub = agente real; fechar portão de etapa sem aprovação do usuário.

## Escopo do 1º ciclo

CRUD de projetos + **solicitação por texto na mesa** + status `accepted_stub` | `needs_confirmation` | `error` + campo `source` (contrato ainda aceita `voice`/`device` no futuro). Hardware (robô de mesa tipo Eilik) **depois** da interface; mesmo contrato de Order. Sem billing, multi-tenant neste ciclo. Landing de marketing fora do monorepo.

## Testes de aceite (resumo)

Ver `docs/projeto/01-definicao.md` e `03-pensamento.md`: projetos; solicitação por texto; ambiguidade/alto impacto→confirmação. Voz/STT fora do caminho crítico até reavaliação.
