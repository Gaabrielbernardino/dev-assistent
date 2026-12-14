# AGENTS.md — Dev Assistant

Controlador de mesa (UI) que **dirige** agentes de código em vários projetos. O usuário não deve precisar abrir IDE para o fluxo principal. **Voz pausada** — solicitação por texto na interface enquanto o modelo de negócio/voz é reavaliado.

Memória do projeto: `docs/projeto/PROJETO.md`. Regras completas: `docs/projeto/02-regras.md`.

## Stack

- **Desktop (host):** Electron (`apps/desktop`) — sobe API + orchestrator + mesa Vite; bridge `deskAssistant.pickDirectory`
- **Mesa:** Vite + React (`apps/desk`) — Ask/solicitação/confirmação (bundle estático; sem Next)
- **Web:** Next.js (`apps/web`) — **só landing**
- **API:** NestJS + TypeScript — projetos, solicitações, confirmações
- **Orquestração:** Python — intenção, confiança, gates
- Docs de produto em português; código/APIs em inglês
- App: `npm run desktop` / `npm run dev:desktop`

## Confirmação (inegociável)

- Dúvida / baixa confiança / ambiguidade → `needs_confirmation`; não executar.
- Alto impacto (`commit`, `push`, `force push`, `merge`, delete, deploy, remotes, secrets, destrutivo) → **sempre** confirmar.
- Só avança após confirmação explícita; “não”/silêncio = não executa.
- _(Aprovado, a implementar na fatia B10 — ainda não existe no código)_ Alto impacto contíguo (mesmo projeto/branch) pode ser **um** aceite que lista cada ação; recusa cancela o grupo.
- _(Aprovado, a implementar nas fatias B2/B5/B10)_ Plano confirmado (Modo Construir) autoriza só passos não-alto-impacto; roteamento de agente nunca pede aceite.

## DoD de fatia

Testes da fatia ok · sem segredos no repo · gates de confirmação respeitados · 5 lentes revisadas · commit só se o usuário pedir.

## A IA de build pode / não pode

- **Pode:** implementar fatias, testes, UI; atualizar `docs/projeto/`; propor spec.
- **Não pode sozinha:** commit/push; pular etapas do brief; expandir escopo; fingir que stub = agente real; fechar portão de etapa sem aprovação do usuário.

## Escopo do 1º ciclo

Landing + CRUD de projetos + **solicitação por texto na mesa** + status `accepted_stub` | `needs_confirmation` | `error` + campo `source` (contrato ainda aceita `voice`/`device` no futuro). Hardware (robô de mesa tipo Eilik) **depois** da interface; mesmo contrato de Order. Sem billing, multi-tenant neste ciclo.

## Testes de aceite (resumo)

Ver `docs/projeto/01-definicao.md` e `03-pensamento.md`: landing; projetos; solicitação por texto; ambiguidade/alto impacto→confirmação. Voz/STT fora do caminho crítico até reavaliação.
