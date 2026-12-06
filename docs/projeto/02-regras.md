# Regras do projeto — Dev Assistant

**Fonte de verdade do agente:** `AGENTS.md` na raiz (resumo operacional). Este arquivo é a versão completa.

## 1. Definição de pronto (DoD)

Uma fatia está pronta quando:
- Atende o objetivo da fatia e os testes de aceite ligados a ela (ver `01-definicao.md`).
- Compila/roda localmente no que for aplicável (web / API / orquestrador).
- Não introduz ação de alto impacto sem gate `needs_confirmation`.
- Sem segredos no repositório; `.env` só via exemplo (`.env.example`).
- Diff revisado com as 5 lentes (Integridade, Produção, Ajuste ao problema, Experiência, Impacto responsável).
- Commit só quando o usuário pedir.

## 2. Política de confirmação (inegociável)

| Situação | Comportamento |
|---|---|
| Baixa confiança, áudio ruim, pedido incompleto/ambíguo | `needs_confirmation` — resume o que entendeu e pergunta; **não** executa |
| Alto impacto | Sempre `needs_confirmation`, mesmo com confiança alta |
| Confirmação explícita do usuário (voz/UI) | Pode avançar (no 1º ciclo: stub) |
| Recusa / silêncio / “não” | Pedido permanece sem executar |

**Alto impacto (lista mínima — expandir com cuidado):**
`commit`, `push`, `force push`, `merge`, delete de branch/arquivo, publish/deploy, alterar remotes, ler/escrever secrets, qualquer comando destrutivo em git ou filesystem fora do sandbox do projeto.

Pedidos de leitura/revisão/dúvida **não** exigem esse gate por padrão (salvo ambiguidade).

## 3. Stack e estrutura

| Camada | Tecnologia | Papel |
|---|---|---|
| Web | Next.js (App Router) + TypeScript | Landing + configuração + UI de pedido **por voz**/confirmação |
| API | NestJS + TypeScript | CRUD projetos, pedidos, confirmações |
| Orquestração / LLM | Python | Interpretação de intenção, confiança, gates |
| Docs de produto | `docs/projeto/` | Briefs e memória (`PROJETO.md`) |

- Monorepo preferível (`apps/web`, `apps/api`, `apps/orchestrator` ou equivalente) quando a implementação começar.
- TypeScript estrito na web/API; tipagem e contratos explícitos entre Nest ↔ Python.
- Português na UI e nos docs de produto; código/identificadores em inglês (`needs_confirmation`, `projectSlug`).

## 4. Padrões de código

- Mudanças pequenas e focadas; sem refatoração oportunista.
- Não criar arquivos/docs que o usuário não pediu (exceto artefatos das etapas em `docs/projeto/` e `AGENTS.md`).
- Sem comentários óbvios; comentar só o não óbvio.
- APIs: REST JSON claro; status de pedido explícito (`accepted_stub` | `needs_confirmation` | `error` | futuros).
- Erros para o usuário: mensagem legível; logs técnicos no servidor.
- Testes automatizados acompanham a fatia (pelo menos o contrato de pedido/confirmação na API/orquestrador).

## 5. Segurança e privacidade

- Segredos só em variáveis de ambiente; nunca commitados.
- No 1º ciclo (single-user/local): não expor a API sem bind consciente; não logar áudio bruto nem prompts completos com secrets.
- Paths de projeto: só paths/aliases cadastrados; sem path traversal para fora do permitido.
- LGPD: no protótipo evitar dado pessoal desnecessário; se gravar áudio/histórico, declarar retenção mínima e opt-out futuro.
- A IA do produto **não** executa alto impacto sem confirmação humana (regra de produto = regra de segurança).

## 6. Acessibilidade e UX

- Contraste e foco de teclado na web de config/pedido.
- Confirmações: texto claro do efeito (“Vou fazer commit e push no projeto X. Confirma?”).
- Fallback texto sempre disponível se a voz falhar.
- Landing: uma composição clara; não parece dashboard genérico.

## 7. Limites do que a IA (assistente de build / agente) pode fazer sozinha

**Pode (Automação/Augmentação):**
- Propor e implementar fatias de código, testes e UI.
- Atualizar `docs/projeto/` ao fechar etapas.
- Rodar comandos locais de build/test com cuidado.

**Não pode sem o usuário:**
- Commit/push (só quando pedido explicitamente).
- Pular etapas do Builder Brief.
- Ampliar escopo (montagem de hardware antes da interface pronta, billing, multi-tenant) sem aprovação.
- Tratar stub como integração real de agente.
- Decidir sozinha o que é “bom o suficiente” no portão de etapa.

## 8. Commits e revisão

- Commit apenas sob pedido explícito do usuário.
- Mensagens curtas focadas no *porquê*.
- Sem `--no-verify`, force push em main, ou amend fora das regras do usuário.
- Revisão: usuário aprova portões de etapa; nas fatias, aplicar as 5 lentes antes de aceitar.

## 9. Idioma

- Comunicação com o usuário e docs de produto: **português**.
- Código, APIs e nomes técnicos: inglês idiomático.
