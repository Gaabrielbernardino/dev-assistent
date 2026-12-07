# Agent backends (Cursor, Antigravity, Claude Code, Codex)

A mesa escolhe o executor via `AGENT_PROVIDER` (global) ou `project.agentProvider`.

Listar: `GET http://127.0.0.1:3001/agent/backends`

## Pré-requisitos

| Provider | Instalar / autenticar | Comando headless usado |
|---|---|---|
| `cursor` | `CURSOR_API_KEY` no `.env` | `@cursor/sdk` |
| `stub` | nenhum | simulação local |
| `antigravity` | instalar `agy`, rodar `agy` 1× e login | `agy -p … --mode=accept-edits --output-format=json` (usage + follow-ups) |
| `claude-code` | instalar Claude Code CLI e login | `claude -p … --permission-mode acceptEdits` |
| `codex` | instalar Codex CLI e login | `codex exec --sandbox workspace-write --json …` |

## Ativar

```env
AGENT_PROVIDER=antigravity
# ou claude-code | codex | cursor | stub
```

Ou no projeto (JSON / PATCH): `"agentProvider": "claude-code"`.

## Flags úteis

- Skip de permissões CLI **ligado por padrão** no headless (`AGENT_CLI_SKIP_PERMISSIONS=0` para desligar)
- `ANTIGRAVITY_MODE=accept-edits` (evite `auto` se a conta não tiver esse modo — trava sem TTY)
- `CLAUDE_CODE_PERMISSION_MODE=acceptEdits` (headless; `dontAsk` nega o que pediria OK)
- `CODEX_SANDBOX=workspace-write` e `CODEX_TRUST=1` na primeira vez no repo

## Mesa (Ask)

- Chip **Agente:** abre o seletor (Cursor / Stub / Antigravity / Claude Code / Codex)
- Mesmo padrão de UX: **pronto / faltando** + **Configurar**
  - `authMode=apiKey` (Cursor): cola a key (salva em `apps/data/provider-config.json`, mascarada na API)
  - `authMode=cli` (Antigravity / Claude / Codex): caminho opcional do bin + hint de login no terminal
  - `authMode=none` (Stub): nada a configurar
- Botão **Atualizar** re-sonda PATH/caminhos comuns/registro User PATH (Windows)
- Preferência salva em `PUT /session/provider`
- Config: `PUT /agent/backends/:id/config`
- Prioridade na execução: `project.agentProvider` → mesa → sessão de trabalho → `AGENT_PROVIDER`

## Modelos por agente

`GET /agent/models?provider=antigravity|cursor|claude-code|codex`

- **Cursor:** catálogo live do SDK (Auto / Composer / …)
- **Antigravity:** `agy models` → famílias + nível `effort` (Low / Medium / High / XHigh)
- **Claude Code / Codex:** live se o CLI listar; senão fallback com níveis
- A mesa mostra o picker do agente ativo; a seleção vai em `session.modelSelection` e vira `--model` / `--effort` no CLI

## Limitações atuais

- Usage/tokens dos CLIs ainda parciais (Cursor continua rico)
- Worktree isolado por pedido ainda não entrou
