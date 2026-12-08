# Reclamações de usuários sobre T3 Code (t3code)

Notas de pesquisa (2024–2026; produto lançado em alpha ~março/2026). Foco no coding agent/control plane de Theo Browne / Ping Labs — **não** confundir com o T3 Stack (`create-t3-app`). Escrita para síntese posterior.

---

## O que é exatamente T3 Code / t3code?

### Takeaway
T3 Code é um **control plane open-source (MIT)** para orquestrar agentes de código já instalados na máquina (Claude Code, Codex, OpenCode, Grok Build, Antigravity, etc.), com UI desktop/web/mobile — **não** é um harness próprio nem um IDE no estilo Cursor.

### Cited Findings
- Site oficial: “The open-source control plane for coding agents”; orquestra Claude Code, Codex, Antigravity, OpenCode, Grok Build, Muse Code; BYO subscription; forkável — [t3.codes](https://t3.codes/).
- Repo `pingdotgg/t3code`: “The best way to control Claude Code, Codex and more from any computer or phone”; MIT; apps desktop (macOS/Windows/Linux), web, iOS, Android; worktrees Git por thread; performance como feature — [GitHub pingdotgg/t3code](https://github.com/pingdotgg/t3code/).
- Docs: T3 Code **não é um harness**; dirige CLIs/harnesses oficiais; código e prompts vão do host ao provider, não pelos servidores T3; host precisa ficar acordado para remote — [T3 Code Docs](https://t3.codes/docs).
- Theo Browne (t3.gg / Ping Labs) criou T3 Stack, T3 Chat e T3 Code — [DesignEng profile](https://www.designeng.tools/resources/theo).
- Lançamento alpha (vídeo YouTube, ~mar/2026): inspirado no Codex app; crítico de performance, worktrees e lock-in só Codex; app early; inicialmente só Codex CLI; gratis/OSS; planos de Claude Code, OpenCode, Cursor, Gemini — [YouTube “It's finally here.”](https://www.youtube.com/watch?v=hDn8-fK3XaU).
- Comparativos 2026: T3 Code = board/delegation surface (worktrees, multi-agent, mobile); Cursor = editor AI-first; Conductor = concorrente macOS paralelo — [continuumcode.ai](https://continuumcode.ai/guides/t3-code-vs-cursor/); [FleetDeck](https://getfleetdeck.com/compare/t3-code-vs-conductor/).

### Inferences
- Quando usuários dizem “t3 code”, quase sempre referem este produto (UI/orquestração), não o T3 Stack de Next/tRPC.
- Queixas de “qualidade do modelo” em geral são do **provider** (Codex/Claude), não do T3 Code — salvo quando o wrapper degrada o harness (ex.: Pi/extensões).

### Gaps
- Contagem exata de stars/issues no momento da pesquisa varia (snippets citam dezenas de milhares de stars e milhares de issues abertas); tratar números de popularidade como aproximados.
- Discord oficial existe (link no README), mas não houve acesso a logs públicos de reclamações nesta rodada.

---

## Quais são as reclamações mais frequentes?

### Takeaway
Os clusters mais fortes e repetidos são: (1) **privacidade/telemetria** (promessa “opt-in” quebrada + leitura de IDs de conta Codex/Claude); (2) **estabilidade/recursos** (RAM, crashes, processos órfãos, DB/worktrees); (3) **fricção de setup** (PATH/CLI no Linux/Windows/WSL); (4) **bugs de Windows** (updater, WSL-only, loops de processo); (5) **maturidade alpha/beta** (menos features vs Codex/Conductor no início; contraste UI).

### Cited Findings

#### Privacidade / telemetria / confiança
- Issue #4123: homepage prometia “No telemetry / Unless you opt in. Full stop.” (Wayback 14 mai 2026); texto removido; telemetria default-on desde ~5 mar 2026; opt-out só via `T3CODE_TELEMETRY_ENABLED=false` (por muito tempo sem UI). Citação do autor: “silently enabling it after publicly promising opt-in telemetry is unacceptable.” — [GitHub #4123](https://github.com/pingdotgg/t3code/issues/4123).
- Comentários na mesma issue: “devs have already stated they don't want to make the telemetry easier to opt out of”; risco enterprise/gov: “breach of legal compliance”; “telemetry was on for 6 or 7 months before it was documented”; usuário: “Shame, I really enjoyed T3Code, but this sneaky behaviour changes make it hard to justify”; outro: tweet viral ~700k views — [GitHub #4123](https://github.com/pingdotgg/t3code/issues/4123).
- Issue #1397: telemetria default; opt-out só env var “undocumented anywhere in the README, docs, or UI” — [GitHub #1397](https://github.com/pingdotgg/t3code/issues/1397).
- EveryDev.ai (24 nov 2026): post viral no X (陳大黄 / @realchendahuang) acusando “blatant data harvesting” (>13k likes, ~1.6M views); teste mitmproxy confirma hashes SHA-256 **sem salt** de account IDs OpenAI/Claude enviados ~10s após launch, **antes** de interação; reinstall mantém os mesmos hashes; **não** envia prompts/código/paths; Theo respondeu e removeu a leitura dos login files — [EveryDev.ai](https://www.everydev.ai/p/tool-t3-code-v0111-sends-hashed-openai-and-claude-account-ids-at-first-launch); thread HN — [HN #50636552](https://news.ycombinator.com/item?id=50636552).
- Fix merged (#42299): analytics deixa de ler `~/.codex/auth.json` e `~/.claude.json`; passa a usar install ID aleatório — [PR #42299](https://github.com/pingdotgg/t3code/pull/42299/files).
- Docs atuais: eventos pseudônimos (provider, modelo, outcome, tokens, versão); opt-out via env/`DO_NOT_TRACK` — [telemetry.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/telemetry.md); [privacy policy](https://t3.codes/privacy-policy).

#### Estabilidade, memória, processos
- Issue #3089: processos MCP `bun server.ts` órfãos após fechar conversas; ~100 conversas → “3.5+ GB RAM and 500%+ CPU”; só `kill -9` funciona (SIGTERM respawna) — [GitHub #3089](https://github.com/pingdotgg/t3code/issues/3089).
- Issue #996: crash em thread pesada; worktrees acumulam sem cleanup automático (no início); orphaned worktrees; snapshot carrega histórico enorme; caso com `state.sqlite` **5.1 GB**, backend RSS ~3.7 GB → OOM V8 → loop de respawn; um monorepo ~1GB `node_modules` por worktree — [GitHub #996](https://github.com/pingdotgg/t3code/issues/996).
- Reddit r/codex: “I've actually seen it freeze sometimes… overall its not bad. I eventually stopped using it” — [r/codex thread](https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/).
- HN: único ponto fraco citado por fã pesado — startup lento / pesado em hardware antigo — [HN #50368179](https://news.ycombinator.com/item?id=50368179).
- Agregado de discussões (fonte secundária citando X + GitHub): crashes 2–4×/dia em beta sob agentes concorrentes; memória 10GB+ no macOS; worktrees misturando main vs isolado; remote stuck reconnecting — [teapawt.org/theo status summary](https://teapawt.org/theo/status/2113515573443445215) *(secundária; tratar com cautela)*.

#### Setup / PATH / providers
- Linux AppImage: “Codex CLI (`codex`) is not installed or not on PATH” apesar de `codex` funcionar no terminal (Homebrew/nvm); sync de PATH era macOS-only — [GitHub #234](https://github.com/pingdotgg/t3code/issues/234), [#632](https://github.com/pingdotgg/t3code/issues/632), [#1139](https://github.com/pingdotgg/t3code/issues/1139); fix [#1100](https://github.com/pingdotgg/t3code/pull/1100).
- Guia comunitário: “An outdated Codex CLI is the single most common cause of a session that hangs”; PATH GUI ≠ shell; porta 3773; app-server Windows — [bugswiki quickstart](https://bugswiki.com/docs/quickstart/).
- Pré-requisito estrutural: precisa ter pelo menos um provider autenticado no host; T3 não revende tokens — [docs](https://t3.codes/docs).

#### Windows
- Updater in-app deixa install incompleto (faltam `v8_context_snapshot.bin` etc., uninstaller 0 bytes); app nunca abre de novo até reinstalar manualmente — [GitHub #27486](https://github.com/pingdotgg/t3code/issues/27486) (aberto, out–nov/2026).
- WSL-only stuck em “Connecting to WSL…” para sempre; splash sem botões; 62 restarts/~13 min; saída só via Task Manager + editar `desktop-settings.json` — [GitHub #14393](https://github.com/pingdotgg/t3code/issues/14393).
- v0.1.14: loop spawnando `codex.exe` a cada 2–3s (watcher `CODEX_HOME`) — [GitHub #49667](https://github.com/pingdotgg/t3code/issues/49667) (fechado após diagnóstico).
- Fullscreen/maximizado: cursor “congela” (muitos casos Chromium+AMD MPO, não só T3) — [GitHub #31726](https://github.com/pingdotgg/t3code/issues/31726).
- FleetDeck: Windows “app only, no background service” vs macOS/Linux — [FleetDeck compare](https://getfleetdeck.com/compare/t3-code-vs-conductor/).

#### UX vs concorrentes / features / autonomia
- Reddit (mar/2026): vs Codex App macOS — “a bit more buggy… and less feature-rich”; usuário prefere Conductor; “only complaint is severe lack of contrast with some text” — [r/codex](https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/).
- Reddit Pi: Codex dentro do T3 “far better than Pi inside T3”; extensões interativas/permission gates degradam experiência; alguém não conseguiu fazer funcionar e foi para **Orca** — [r/PiCodingAgent](https://www.reddit.com/r/PiCodingAgent/comments/1xce0a2/anyone_tried_t3code_with_pi/).
- HN: fraqueza relativa — customização e **parity** de skills/harnesses entre providers — [HN #50368179](https://news.ycombinator.com/item?id=50368179).
- HN sobre volume de commits/fixes: “you know the amount of review that is going on, to end up with so much broken stuff” — [HN #50414110](https://news.ycombinator.com/item?id=50414110).
- Pricing do T3 Code em si: tipicamente **$0** (OSS); custo = assinaturas Claude/Codex etc. — não há cobrança própria; reclamações de preço tendem a ser do provider, não do T3 — [t3.codes](https://t3.codes/), [FleetDeck](https://getfleetdeck.com/compare/t3-code-vs-conductor/).

### Inferences
- A crise de confiança (telemetria) é a reclamação **mais reputacionalmente danosa**, mesmo quando o payload não inclui código/prompts.
- Estabilidade sob multi-agent/worktrees é o principal pain **operacional** do power user.
- Windows/WSL ainda carrega mais “gotchas” de host do que macOS nos relatos citados.
- “Model quality” raramente é atribuída ao T3; o produto herda qualidade e falhas dos CLIs.

### Gaps
- Ranking quantitativo de frequência (ex.: % de issues por label) não foi medido com export sistemático da issue tracker.
- Poucas reclamações explícitas sobre “agent autonomy too dangerous” / safety gates do próprio T3 (há permission modes Supervised/Auto/Full access na docs, mas pouco debate público encontrado).

---

## Elogios vs críticas (contraste)

### Takeaway
Há um padrão bipolar: power users elogiando workflow multi-agent/remoto/inbox como “melhor que tudo”, vs. críticos focados em telemetria/confiança, bugs alpha e peso de recursos — às vezes no **mesmo** usuário (“gostei, mas telemetria me fez desistir”).

### Cited Findings

#### Elogios concretos
- HN: “Completely free… desktop app and the mobile app… accomplishing tons of stuff while I'm out… Blows away the official Claude Code mobile app… switch between my Claude and Codex monthly subscriptions… not particularly a big fan of Theo” — [HN #49298335](https://news.ycombinator.com/item?id=49298335).
- HN: “strongest… interconnecting all agent harnesses… truly phenomenal remote sessions”; “inbox style workflow” — [HN #50368179](https://news.ycombinator.com/item?id=50368179).
- HN (peepee1982): switch mid-conversation; environments multi-machine; visual responses; MCP compartilhado; Snooze/Settle/Archive; citations; diffs por turn; subagents — “better in every regard” que Claude Desktop, Copilot App, OpenCode Desktop, CLIs, VS Code/Zed agents — [HN #50368179](https://news.ycombinator.com/item?id=50368179).
- HN: “primary agentic coding tool right now” apesar de “a few weaknesses compared to Claude desktop” — [HN #50414110](https://news.ycombinator.com/item?id=50414110).
- Reddit: “LOVE it… I wish pi had this level of app layer” — [r/PiCodingAgent](https://www.reddit.com/r/PiCodingAgent/comments/1xce0a2/anyone_tried_t3code_with_pi/).
- Multi-repo: “feature keeping a lot of people on legacy Cursor” — [HN #50588007](https://news.ycombinator.com/item?id=50588007).

#### Críticas concretas (contraste)
- Telemetria/promessa quebrada + IDs de conta → abandono: “Hard to justify” / “not cool” — [#4123](https://github.com/pingdotgg/t3code/issues/4123); viral X — [EveryDev](https://www.everydev.ai/p/tool-t3-code-v0111-sends-hashed-openai-and-claude-account-ids-at-first-launch).
- Alpha: mais buggy / menos features que Codex App ou Conductor — [r/codex](https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/).
- Congelamentos → “eventually stopped using it” — [r/codex](https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/).
- “utter trash, like most AI tools” (comentário isolado, baixa qualidade) — [r/codex](https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/).
- Preferência por Orca quando T3 “couldn't get it to work” — [r/PiCodingAgent](https://www.reddit.com/r/PiCodingAgent/comments/1xce0a2/anyone_tried_t3code_with_pi/).
- Pesado no boot; Pi CLI ainda usado para “quick question” — [HN #50368179](https://news.ycombinator.com/item?id=50368179).
- Volume absurdo de commits/fixes interpretado como pouco review humano — [HN #50414110](https://news.ycombinator.com/item?id=50414110).

### Inferences
- O produto compete no eixo **orquestração/remoto/multi-provider**, não no eixo “melhor modelo” ou “melhor editor”.
- Críticas de produto (bugs, PATH, WSL) são típicas de software jovem; críticas de telemetria atacam a marca Theo/Ping e o discurso “OSS trust”.

### Gaps
- Poucos benchmarks públicos lado a lado (latência UI, taxa de crash) além de anedotas.
- Sentimento YouTube (comentários do launch) não foi amostrado sistematicamente nesta pesquisa.

---

## Modos de falha recorrentes

### Takeaway
Os failure modes que mais se repetem: telemetria/identificação indesejada; OOM/crash por histórico/worktrees/MCP leak; provider CLI não encontrado ou desatualizado; host Windows/WSL em estado irrecuperável pela UI; loops de processo/provider; degradação de harnesss com extensões interativas.

### Cited Findings
- **Identidade cross-app persistente:** hash de account IDs Codex/Claude sobrevive a reinstall até fix 0.1.12 — [EveryDev](https://www.everydev.ai/p/tool-t3-code-v0111-sends-hashed-openai-and-claude-account-ids-at-first-launch); [PR #42299](https://github.com/pingdotgg/t3code/pull/42299/files).
- **Opt-out incompleto:** `T3CODE_TELEMETRY_ENABLED=false` parava usage stats mas ainda podia enviar trace a Axiom (relato HN nov/2026) — [HN #50636552](https://news.ycombinator.com/item?id=50636552); issue #4123 menciona fix parcial de relay tracing (#14413) vs default-on ainda aberto politicamente.
- **Memory death spiral:** SQLite/projection gigante → V8 OOM → desktop respawna backend → loop; worktrees órfãs e `node_modules` duplicados — [#996](https://github.com/pingdotgg/t3code/issues/996).
- **Process leak:** MCP plugins `bun server.ts` não morrem com a conversa — [#3089](https://github.com/pingdotgg/t3code/issues/3089).
- **PATH/GUI mismatch:** CLI no terminal, “not found” no desktop (Linux AppImage; nvm/brew) — [#234](https://github.com/pingdotgg/t3code/issues/234), [#1139](https://github.com/pingdotgg/t3code/issues/1139).
- **CLI desatualizado → hang no initialize** — [bugswiki](https://bugswiki.com/docs/quickstart/).
- **WSL-only brick:** splash infinito sem fallback UI — [#14393](https://github.com/pingdotgg/t3code/issues/14393).
- **Broken update Windows:** install parcial sem rollback — [#27486](https://github.com/pingdotgg/t3code/issues/27486).
- **Provider watcher feedback loop** (Codex spawn storm) — [#49667](https://github.com/pingdotgg/t3code/issues/49667).
- **Thread stuck “in progress”** após stop / disco cheio; erro pouco exposto na UI — [#2212](https://github.com/pingdotgg/t3code/issues/2212).
- **Host sleep:** docs admitem que remote pausa se host dormir — [docs](https://t3.codes/docs).
- **Paridade de skills/extensões:** Pi/extensões interativas piores dentro do T3 — [r/PiCodingAgent](https://www.reddit.com/r/PiCodingAgent/comments/1xce0a2/anyone_tried_t3code_with_pi/).

### Inferences
- Muitos modos de falha vêm da arquitetura host+multi-CLI+worktrees (estado local complexo), não só de “bugs de UI”.
- Melhorias pós-alpha (cleanup de worktrees, opt-out documentado, fix de account IDs) mitigam parte, mas a memória social da telemetria permanece.

### Gaps
- Taxa de recorrência pós-fix (quanto % dos usuários ainda vê leaks/OOM em 0.1.x) não está medida publicamente.
- Discord/support tickets internos inacessíveis.

---

## O que dizem Reddit, HN, X, GitHub, Discord, YouTube

### Takeaway
GitHub Issues é a fonte mais densa de bugs concretos; HN mistura fanáticos e ceticismo técnico; Reddit tem threads curtas (Codex launch, Pi); X teve um **incidente viral de telemetria** (nov/2026) confirmado por jornalismo independente; Discord/YouTube comments pouco amostrados aqui.

### Cited Findings

#### GitHub
- Issues exemplares acima (#4123, #1397, #996, #3089, #14393, #27486, #234, #1139, #2212, #49667) cobrem privacidade, estabilidade, Windows, setup.
- CONTRIBUTING do repo admite “limited review capacity”; features precisam de discussion aprovada — [README](https://github.com/pingdotgg/t3code/).
- HN comenta o flood de commits/fixes como sinal de muito broken / pouco review humano — [HN #50414110](https://news.ycombinator.com/item?id=50414110).

#### Hacker News
- Launch early (mar/2026): pouca discussão — [HN #47283655](https://news.ycombinator.com/item?id=47283655).
- Nov/2026: threads de uso real com elogios fortes a remote/inbox/multi-harness e crítica leve a peso/customização — [HN #50368179](https://news.ycombinator.com/item?id=50368179), [#49298335](https://news.ycombinator.com/item?id=49298335), [#50414110](https://news.ycombinator.com/item?id=50414110).
- Telemetria account IDs: discussão factual + “what’s the problem?” vs concern de usar login files de outros apps — [HN #50636552](https://news.ycombinator.com/item?id=50636552).

#### Reddit
- r/codex (mar/2026): Linux support cedo elogiável; contraste UI; buggy vs Codex App; freezes; alguém parou de usar — [thread](https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/).
- r/PiCodingAgent (out/2026): amor pelo app layer vs fricção Pi/extensões; menção a Orca como alternativa — [thread](https://www.reddit.com/r/PiCodingAgent/comments/1xce0a2/anyone_tried_t3code_with_pi/).

#### X / Twitter
- Post viral (≈24 nov 2026) de @realchendahuang sobre coleta de IDs; ~1.6M views / 13k+ likes segundo EveryDev; Theo respondeu publicamente; fix rápido — [EveryDev.ai](https://www.everydev.ai/p/tool-t3-code-v0111-sends-hashed-openai-and-claude-account-ids-at-first-launch).
- Relato em #4123 de tweet ~700k views e bloqueio do autor do post (não verificado independentemente nesta rodada) — [GitHub #4123](https://github.com/pingdotgg/t3code/issues/4123).
- **Ferramenta XSearch indisponível nesta sessão**; amostragem direta de posts além do relatado por EveryDev/HN não foi possível.

#### YouTube
- Vídeo oficial de lançamento: posicionamento (não é IDE; controla harnesses oficiais; early; Codex-first) — [YouTube](https://www.youtube.com/watch?v=hDn8-fK3XaU).
- Comentários do vídeo **não** foram coletados sistematicamente.

#### Discord
- Canal oficial linkado no README; conteúdo de reclamações **não acessível** via web search nesta pesquisa.

### Inferences
- O “momento definidor” de reclamação pública em 2026 foi a telemetria/account IDs no X, não a qualidade de código gerado.
- Fora disso, a conversa de usuários power-user em HN é surpreendentemente positiva relativa ao estágio do produto — o contraste com GitHub issues sugere seleção: quem ama fala no HN; quem sofre abre issue.

### Gaps
- Sem dump de Discord; sem amostragem de comments YouTube; XSearch falhou (conta sem acesso).
- Poucas threads Reddit de alto volume além das duas citadas.
- Não há survey NPS/público com amostra grande — só evidência qualitativa.

---

## Desambiguação de naming (registro)

| Nome | O que é | Relação |
|------|---------|---------|
| **T3 Code / t3code** | Control plane OSS para coding agents (este doc) | Produto alvo |
| **T3 Stack / create-t3-app** | Starter Next.js + tRPC + Prisma etc. | Outro produto Theo; **não** é o coding agent |
| **T3 Chat** | Chat AI de Theo/Ping | Produto irmão, não coding agent |
| **Codex / Claude Code** | Harnesses oficiais OpenAI/Anthropic | Providers orquestrados **por** T3 Code |
| **Conductor / Orca / OpenCode Desktop** | Concorrentes de board/agent UI | Mencionado em comparações |

---

## Fontes primárias prioritárias (checklist)

1. [https://t3.codes/](https://t3.codes/)  
2. [https://t3.codes/docs](https://t3.codes/docs)  
3. [https://github.com/pingdotgg/t3code](https://github.com/pingdotgg/t3code)  
4. [https://github.com/pingdotgg/t3code/issues/4123](https://github.com/pingdotgg/t3code/issues/4123)  
5. [https://www.everydev.ai/p/tool-t3-code-v0111-sends-hashed-openai-and-claude-account-ids-at-first-launch](https://www.everydev.ai/p/tool-t3-code-v0111-sends-hashed-openai-and-claude-account-ids-at-first-launch)  
6. [https://news.ycombinator.com/item?id=50368179](https://news.ycombinator.com/item?id=50368179)  
7. [https://news.ycombinator.com/item?id=50636552](https://news.ycombinator.com/item?id=50636552)  
8. [https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/](https://www.reddit.com/r/codex/comments/1rn75r5/t3_code_is_out/)  
9. [https://www.reddit.com/r/PiCodingAgent/comments/1xce0a2/anyone_tried_t3code_with_pi/](https://www.reddit.com/r/PiCodingAgent/comments/1xce0a2/anyone_tried_t3code_with_pi/)  
10. [https://github.com/pingdotgg/t3code/issues/996](https://github.com/pingdotgg/t3code/issues/996)  
11. [https://github.com/pingdotgg/t3code/issues/14393](https://github.com/pingdotgg/t3code/issues/14393)  
12. [https://github.com/pingdotgg/t3code/issues/27486](https://github.com/pingdotgg/t3code/issues/27486)  
