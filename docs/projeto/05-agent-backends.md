# Agent backends (Cursor, Antigravity, Claude Code, Codex)

A mesa escolhe o executor via `AGENT_PROVIDER` (global) ou `project.agentProvider`.

Listar: `GET http://127.0.0.1:3001/agent/backends`

Uso/contas: `GET http://127.0.0.1:3001/agent/usage` (UI: **Uso** no header da Ask)

| Provider | Fonte | O que aparece |
|---|---|---|
| Antigravity | `agy usage --json` | Barras semana / 5 h |
| Claude Code | probe `claude -p` stream-json → `rate_limit_event` | Barras 5 h / 7 d (+ `auth status`) |
| Codex | `codex doctor --json` | Tipo ChatGPT vs API key (cotas 5h/semana só na TUI `/usage` ou ChatGPT Settings) |
| Cursor | sessão do IDE local (`state.vscdb`, Windows decrypt) + API key/SDK | Barras Pro: Cursor Models / Other Models / Plano (`usage-summary`); execução continua no `@cursor/sdk` |

## Pré-requisitos

| Provider | Instalar / autenticar | Comando headless usado |
|---|---|---|
| `cursor` | `CURSOR_API_KEY` na mesa/`.env` (execução); cotas Pro leem a sessão do Cursor IDE nesta máquina | `@cursor/sdk` |
| `antigravity` | instalar `agy`, rodar `agy` 1× e login | `agy -p … --mode=accept-edits --output-format=stream-json` + `--print-timeout` (browser abre em OAuth) |
| `claude-code` | instalar Claude Code CLI e login | `claude -p … --permission-mode bypassPermissions --output-format stream-json --verbose` (progresso por ferramenta/arquivo na mesa) |
| `codex` | instalar Codex CLI e login (ChatGPT OAuth ou API key) | `node …/codex.js exec …` — conta **ChatGPT** só aceita modelo padrão (`auto`, sem `--model`); API key pode listar outros |

## Ativar

```env
AGENT_PROVIDER=antigravity
# ou claude-code | codex | cursor
```

Ou no projeto (JSON / PATCH): `"agentProvider": "claude-code"`.

## Flags úteis

- Skip de permissões CLI **ligado por padrão** no headless (`AGENT_CLI_SKIP_PERMISSIONS=0` para desligar)
- `ANTIGRAVITY_MODE=accept-edits` (evite `auto` se a conta não tiver esse modo — trava sem TTY)
- `ANTIGRAVITY_OUTPUT_FORMAT=stream-json` (padrão; progresso por ferramenta)
- `ANTIGRAVITY_PRINT_TIMEOUT=5m` (padrão; tempo para concluir login/OAuth em background)
- Login/OAuth: pedidos como “codex login” / “autenticar Claude” rodam o CLI **direto** (não via agente intermediário), mantêm o servidor local (ex.: `:1455`) até o callback, e abrem só a URL `authorize` no navegador (`CI` não é forçado; `AGENT_CLI_FORCE_CI=1` só se precisar)
- `CLAUDE_CODE_PERMISSION_MODE=bypassPermissions` (padrão headless; `acceptEdits` pede Bash e trava sem TTY; `dontAsk` nega o que pediria OK)
- `CLI_STALL_ABORT_MS=180000` — interrompe CLI sem sinais e devolve fallback (status falhou + resumo); `0` desliga
- Heartbeat de status continua após a 1ª saída (`sem novos sinais há Ns` / `aguardando aprovação`)
- `CODEX_SANDBOX=workspace-write` e `CODEX_TRUST=1` na primeira vez no repo

## Mesa (Ask)

- Chip **Agente:** abre o seletor (Cursor / Antigravity / Claude Code / Codex)
- Mesmo padrão de UX: **pronto / faltando** + **Configurar**
  - `authMode=apiKey` (Cursor): cola a key (salva em `apps/data/provider-config.json`, mascarada na API)
  - `authMode=cli` (Antigravity / Claude / Codex): caminho opcional do bin + **login verificado** (`claude auth status` / `codex doctor` / `agy usage`); só `pronto` com auth real
  - Botão **Fazer login** no seletor: `POST /agent/backends/:id/login` (CLI + browser, **sem** criar pedido). Pedido por voz “login no Claude” também funciona.
  - **Claude Code:** a página OAuth mostra um código (“Cole isso em Claude Code”). A mesa abre um diálogo para colar o código (`POST /agent/backends/claude-code/login/code` → stdin do CLI). Sem esse passo o login fica preso.
- Botão **Atualizar** re-sonda PATH/caminhos comuns/registro User PATH (Windows)
- Preferência salva em `PUT /session/provider`
- Config: `PUT /agent/backends/:id/config`
- Prioridade na execução: `project.agentProvider` → mesa → sessão de trabalho → `AGENT_PROVIDER`

## Modelos por agente

`GET /agent/models?provider=antigravity|cursor|claude-code|codex`

- **Cursor:** catálogo live do SDK (Auto / Composer / …)
- **Antigravity:** `agy models` → famílias + nível `effort` (Low / Medium / High / XHigh)
- **Claude Code:** lê `~/.claude/cache/model-catalog/` (cache do próprio CLI); se ausente, usa catálogo curado (Opus/Sonnet/Fable/Haiku 5.x + overflow). Não chama `claude models` — isso vira prompt.
- **Codex:** live se o CLI listar; senão fallback (`auto` + effort)
- A mesa mostra o picker do agente ativo; a seleção vai em `session.modelSelection` e vira `--model` / `--effort` no CLI

## Limitações atuais

- Cotas Cursor: não há `cursor usage --json` na CLI; o painel **Uso** lê `cursor.com/api/usage-summary` com a sessão do IDE (token `cursor-safe-storage` descriptografado no Windows). API key sozinha não expõe barras Pro.
- Worktree isolado por pedido ainda não entrou
