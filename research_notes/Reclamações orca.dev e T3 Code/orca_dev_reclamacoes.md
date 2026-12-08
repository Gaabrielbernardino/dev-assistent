# Reclamações de usuários sobre orca.dev (Orca ADE)

## O que exatamente é o orca.dev / Orca no espaço de coding agents?

### Takeaway
`orca.dev` (também referido antes como `onorca.dev`) é o **Orca ADE** da Stably AI: um ambiente desktop open source (MIT) para orquestrar múltiplos agentes CLI de código em paralelo por worktrees Git; não é modelo próprio nem SaaS de inferência. Há ambiguidade de marca com outros “Orca”, então foi necessário desambiguar.

### Cited Findings
- O site e docs oficiais descrevem Orca como IDE/ADE open source para rodar Claude Code, Codex e outros agentes em paralelo por worktree isolada, com desktop + mobile + remoto — [orca.dev](https://orca.dev/); [Docs “What is Orca?”](https://orca.dev/docs).
- A documentação afirma explicitamente “not a model” e “bring your own subscriptions” (Claude/Codex etc.) — [https://orca.dev/docs](https://orca.dev/docs).
- O repositório oficial é `stablyai/orca` (licença MIT) e homepage `orca.dev` — [https://github.com/stablyai/orca](https://github.com/stablyai/orca).
- Há confusão de naming com “Orca Security” (produto de cloud security sem relação com coding agents) e outras marcas “Orca”; G2 mostra páginas separadas para Orca Security — [https://www.g2.com/products/orca-security/reviews](https://www.g2.com/products/orca-security/reviews).
- Review independente destaca explicitamente que `onorca.dev` redireciona para `orca.dev` e não é produto diferente — [https://rankagents.app/blog/orca-review](https://rankagents.app/blog/orca-review).

### Inferences
- A identificação correta do alvo é: **Orca ADE (stablyai/orca, orca.dev)**, não Microsoft Orca, Orca Security, DEX Orca etc.
- Muitas críticas de usuários são sobre **camada de orquestração/UX/remoto**, não sobre “qualidade do modelo base”, porque o modelo é BYO.

### Gaps
- Não encontrei material confiável de 2024–2025 sobre esse produto específico; a maioria dos sinais públicos encontrados concentra-se em 2026 (produto relativamente novo).

## Quais são as reclamações mais frequentes (e o contraste elogios vs críticas)?

### Takeaway
As queixas mais recorrentes em canais públicos 2026 são: **chat UI frágil (principalmente com SSH/remoto), bugs de UI, lentidão/lag (especialmente remoto/mobile/diffs), fricção de permissões no macOS e consumo/complexidade**. Em contraste, os elogios se concentram em orquestração multiagente, worktrees isoladas, mobilidade e integração remota.

### Cited Findings
- Usuários no Reddit relatam Chat UI “quebrando”, necessidade de voltar ao terminal, sensação de fragilidade e UX “clunky” — [r/ClaudeCode thread](https://www.reddit.com/r/ClaudeCode/comments/1vwjgyv/orca_ade_is_incredible/).
- Reclamações de performance/lag: “slower than Claude CLI”, “slow and laggy doing remote work” — [mesma thread](https://www.reddit.com/r/ClaudeCode/comments/1vwjgyv/orca_ade_is_incredible/).
- Reclamações mobile (iOS/phone): atraso de input, experiência “quase inutilizável” para alguns cenários — [r/ClaudeCode phone thread](https://www.reddit.com/r/ClaudeCode/comments/1wancu2/orca_is_great_but_phone_experience_is_bad_how_to/).
- HN menciona bugs de UI (“buttons don’t work”, “menus don’t disappear”) e decisão de voltar para concorrente por estabilidade — [HN item 50369863](https://news.ycombinator.com/item?id=50369863).
- HN também traz reclamação de perda de conexão com workspaces e recuperação difícil — [HN item 50372338](https://news.ycombinator.com/item?id=50372338).
- Em subreddit do Orca, relato de funcionalidade remota “still buggy” (com melhora após update) — [r/OrcaADE remote issue](https://www.reddit.com/r/OrcaADE/comments/1waadft/remote_server_terminal_window_issue/).
- Relatos de peso/recursos e UI com lag (“1.4 GB RAM fresh install”, app continua em background) — [r/OrcaADE RAM thread](https://www.reddit.com/r/OrcaADE/comments/1xelv66/14gb_ram_fresh_install_using_brew_no_harnesses/).
- Fator segurança/permissão: usuário comenta desconforto com pedido de acesso amplo a disco — [r/ClaudeCode orchestration thread](https://www.reddit.com/r/ClaudeCode/comments/1wgutzu/orca_for_orchestration_anyone_using_it_here_with/).
- Product Hunt (amostra pequena) é majoritariamente positiva, mas cita limitação de navegação “jump to usage” e dependência de SSH/WSL em alguns fluxos — [Product Hunt reviews](https://www.producthunt.com/products/orca-5/reviews).
- Em contraste, elogios frequentes: produtividade em paralelo, worktree por agente, controle de múltiplas sessões/subscriptions, acesso remoto e mobile — [Product Hunt](https://www.producthunt.com/products/orca-5); [HN 50372338](https://news.ycombinator.com/item?id=50372338); [Reddit](https://www.reddit.com/r/ClaudeCode/comments/1vwjgyv/orca_ade_is_incredible/).

### Inferences
- O padrão de dor é de produto “power-user / ship rápido”: alto valor para usuários avançados, mas com custo de estabilidade/consistência em partes da UX.
- Não aparece queixa forte de “preço do Orca” em si (app é gratuito); a frustração econômica tende a migrar para custo/quota dos provedores de agente usados em paralelo.

### Gaps
- Sinal sobre privacidade/lock-in é mais narrativo que empírico; há posicionamento de “sem lock-in” no marketing, mas poucos relatos independentes profundos de auditoria de dados.
- Não encontrei base robusta e auditada de reviews com alto volume (ex.: centenas de reviews específicas de Orca ADE em G2/Capterra).

## Há modos de falha recorrentes? O que dizem Reddit, HN, GitHub, Product Hunt, X/Discord/review sites?

### Takeaway
Sim. GitHub Issues + relatos comunitários mostram padrões repetidos: **quebras no Chat UI remoto/SSH, streams travando (“Sending…”), suporte incompleto de chat estruturado em alguns agentes remotos, stutter/flicker em diff grande e fricção de permissões macOS/TCC**. Já X/Twitter e Discord tiveram evidência limitada nesta coleta.

### Cited Findings
- Falha recorrente de Chat UI em SSH/remoto (mensagem não enviada, sessão não inicia) documentada em issue com workaround e fix posterior — [Issue #33768](https://github.com/stablyai/orca/issues/33768).
- Chat remoto com stream silenciosamente travado (“Sending…”), exigindo reabrir tab; corrigido em release seguinte — [Issue #39926](https://github.com/stablyai/orca/issues/39926).
- Histórico de limitação/fragilidade em Chat mode para SSH em 2026, inclusive confirmação de manutenção/roadmap — [Issue #22065](https://github.com/stablyai/orca/issues/22065).
- Limitação ainda aberta para certos agentes em SSH: sem structured chat surface, apenas terminal — [Issue #53309](https://github.com/stablyai/orca/issues/53309); [Issue #33615](https://github.com/stablyai/orca/issues/33615).
- Performance de revisão de código: combined diff com flicker/jumps/stutter reportado por múltiplos usuários; esforços de correção/perf em PRs — [Issue #26541](https://github.com/stablyai/orca/issues/26541); [Issue #40565](https://github.com/stablyai/orca/issues/40565); [Issue #35785](https://github.com/stablyai/orca/issues/35785); [PR #43320](https://github.com/stablyai/orca/pull/43320).
- Fricção de permissões macOS/TCC e re-prompt/EPERM após updates em alguns cenários — [Issue #9756](https://github.com/stablyai/orca/issues/9756); [Issue #13921](https://github.com/stablyai/orca/issues/13921); [Issue #20007](https://github.com/stablyai/orca/issues/20007); [Issue #17600](https://github.com/stablyai/orca/issues/17600).
- Em HN/Reddit há repetição de relatos de bugs de UI, lag remoto/mobile, mas também de melhora contínua por updates frequentes — [HN 50369863](https://news.ycombinator.com/item?id=50369863); [HN 50372338](https://news.ycombinator.com/item?id=50372338); [Reddit thread principal](https://www.reddit.com/r/ClaudeCode/comments/1vwjgyv/orca_ade_is_incredible/).
- Product Hunt mostra sentimento mais positivo e pouca crítica dura (amostra curta), com 5 reviews — [Product Hunt reviews](https://www.producthunt.com/products/orca-5/reviews).
- Sobre preço/billing: comunicação oficial de “free/open-source + BYO subscription + sem markup de modelo” — [Orca Bots page](https://orca.dev/bots); [GitHub repo](https://github.com/stablyai/orca).
- X/Twitter: não consegui extrair posts via ferramenta disponível nesta execução (indisponibilidade de busca X), então não há evidência primária de X nesta nota.

### Inferences
- Falhas recorrentes parecem mais de **integração e sincronização de superfícies** (chat/stream/render/remoto/permissões) do que de “agente autônomo tomando ação destrutiva sem confirmação”; este último ponto não emergiu forte nas fontes coletadas.
- Para “billing surprises”, o risco principal aparente é indireto: orquestrar vários agentes acelera consumo das subs do usuário (não cobrança da plataforma Orca em si).
- Discord aparece indiretamente via espelhamento para GitHub issue bot em alguns casos, mas faltou coleta direta ampla de discussões Discord.

### Gaps
- **X/Twitter:** busca indisponível na conta/ferramenta usada; sem amostra direta de posts para 2024–2026.
- **Discord:** sem crawling direto de servidor; só sinais via posts espelhados em GitHub.
- **Review sites tradicionais:** sinal limitado e parcialmente confuso por homônimos (ex.: Orca Security). Não há dataset robusto público encontrado equivalente a NPS/review auditado específico do Orca ADE.
