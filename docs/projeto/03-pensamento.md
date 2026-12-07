# Etapa 3 — Pensamento

## 1. Plano de delegação

| Capacidade | Modo | O que a IA faz | O que eu decido |
|---|---|---|---|
| Empatia | Augmentação | Traduz dores em copy/fluxos; propõe textos de confirmação por voz | Tom, se a confirmação falada/UI parece natural |
| Design | Augmentação | Landing + config + UI de pedido **por voz** (mic, estados ouvindo/confirmando) | Aprova visual; veta genérico/dashboard |
| Arquitetura | Augmentação | Monorepo, contratos Nest↔Python, canal de pedido compartilhado web↔hardware futuro | Contesta o que não cabe agora; quando abrir fase hardware |
| Implementação | Automação | Código, testes, Web Speech / captura de voz, wiring | Aceita fatia após 5 lentes |
| Julgamento | Agência limitada / Augmentação | Trade-offs e riscos (STT, ruído, falso positivo alto impacto) | Portões, escopo, ship |
| Shipping | Augmentação | Run local, depois checklist hardware | Quando montar o robô físico; se stub basta para demo |

## 2. Requisito de produto (mensurável)

Em ambiente local, o usuário cadastra ao menos um projeto com alias falável e **faz um pedido por voz** (texto só como fallback se o mic falhar): em **&lt; 5 s** após o fim da fala (ou envio do texto), o sistema devolve JSON/UI com `project`, `intent`, `status` ∈ {`accepted_stub`, `needs_confirmation`, `error`} e `source` ∈ {`voice`, `text`}. Ambiguidade ou alto impacto **nunca** viram `accepted_stub` sem confirmação explícita (voz ou UI). Landing explica assistente de mesa por voz + visão do robô físico, sem login, em **&lt; 10 s** de leitura da hero.

## 3. Spec técnica (meia página)

### Componentes

```
[Mic / Web Speech] ──texto──► [Next.js web] ──REST──► [NestJS API] ──HTTP──► [Python orchestrator]
                                    │                      │                      │
                              UI voz+confirm,        projects, orders,      intent, confidence,
                              landing, config        confirm/reject         highImpact, status

                    (futuro) [Robô de mesa] ──mesmo contrato de Order──► NestJS API
```

- **Web (`apps/web`):** `/` landing; `/app/ask` com **captura de voz primeiro** (Web Speech API ou equivalente), fallback texto, painel de confirmação; projetos via chip na Ask (sem rota `/app/projects`).
- **API (`apps/api`):** NestJS; persistência leve (SQLite/JSON); CRUD projetos; `POST /orders` aceita `utterance` + `source`; confirm/reject.
- **Orchestrator (`apps/orchestrator`):** Python; texto + lista de projetos → `{ projectSlug, intent, confidence, highImpact, status, confirmationPrompt? }`. LLM se houver chave; senão heurísticas.
- **Hardware (fase posterior):** robô assistente de mesa (referência de produto: companheiro tipo Eilik) — mic/alto-falante/presença física. **Só depois** da interface completa. Software já expõe o **mesmo contrato de pedidos** para o device plugar sem redesenhar o núcleo.

### Contratos (essencial)

**Project:** `id`, `name`, `speakableAlias`, `createdAt`  
**Order:** `id`, `utterance`, `source` (`voice`|`text`| futuro `device`), `projectSlug?`, `intent?`, `status`, `highImpact`, `confirmationPrompt?`, `createdAt`  
**Status:** `accepted_stub` | `needs_confirmation` | `error` | `rejected`

### Trade-offs

| Escolha | Por quê | Custo |
|---|---|---|
| Voz no 1º ciclo (fatia cedo) | Funcionalidade principal do produto | Depende de permissão de mic / suporte do browser |
| Texto como fallback | Acessibilidade e debug | Não pode ser o único caminho feliz na demo |
| Stub de execução de agente | Cabe em dias | Não altera repos ainda |
| Hardware depois da UI | Montagem física não bloqueia o controlador | Device channel só contrato/`source` por enquanto |
| Heurística + LLM opcional | Demo sem chave | Intents limitados no fallback |

### Fora da spec **agora** (fase hardware depois)

Firmware, eletrônica, caixa do robô, BLE/Wi‑Fi do device, TTS no hardware. Auth rica, multi-tenant, chamada real Cursor/Claude Code.

### Roadmap hardware (após interface)

1. Interface web + voz + confirmação estáveis.  
2. Contrato device (auth de aparelho, `source=device`, eventos de confirmação por botão/voz no robô).  
3. Montagem do robô de mesa e integração ao mesmo Nest API.

## 4. Testes apertados (executáveis)

| # | Caso | Passa se |
|---|---|---|
| T1 | GET landing | Hero: voz + controlador + visão de assistente físico; sem auth |
| T2 | POST projeto + alias | GET lista contém o projeto |
| T3 | Order por voz (ou utterance com `source=voice`) revisão no projeto cadastrado | `intent≈review`, `projectSlug` certo, `status=accepted_stub`, `source=voice` em &lt; 5 s |
| T4 | Dois projetos; fala/nomeia um | `projectSlug` = o nomeado |
| T5 | Projeto inexistente | `status=error` |
| T6 | Ambíguo / baixa confiança | `needs_confirmation`; não `accepted_stub` |
| T7 | “commit e push…” | `needs_confirmation` + `highImpact`; confirm → stub; sem confirm → não avança |
| T8 | Mic negado / STT indisponível | UI oferece fallback texto sem quebrar o fluxo |
| **Borda B1** | Utterance vazia | `status=error` |
| **Borda B2** | Confirm em order que não pede confirmação | 409/error |

## 5. Fatias (voz cedo — não opcional)

1. **Skeleton monorepo** — web, api, orchestrator sobem local.
2. **Projects API + UI** — CRUD; T2.
3. **Orchestrator intent** — texto → project/intent/confidence/highImpact; T3–T6 (entrada textual), B1.
4. **Orders API + confirmação** — create/confirm/reject + `source`; T7, B2.
5. **Ask UI com voz (principal)** — mic, estados (ouvindo / processando / confirmar), envio `source=voice`; fallback texto; T3 com voz, T8.
6. **Landing** — produto por voz + teaser do robô de mesa; T1.
7. **(Fase posterior)** Hardware físico + `source=device` — fora deste ciclo de interface.

Ordem de demo do 1º ciclo: **1→2→3→4→5→6**. Hardware só após a interface estar construída.
