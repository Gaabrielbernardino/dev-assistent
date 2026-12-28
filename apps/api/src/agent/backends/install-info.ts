import type { AgentBackendId } from '../backend.js';

export type ProviderAuthMode = 'apiKey' | 'cli' | 'none';

export type AgentInstallInfo = {
  id: AgentBackendId;
  label: string;
  summary: string;
  docsUrl: string;
  /** Comandos sugeridos (Windows primeiro quando aplicável). */
  installSteps: string[];
  verifyCommand: string;
  binEnvKeys: string[];
  defaultBin: string | null;
  /** Como este provider autentica na mesa (padrão único de UX). */
  authMode: ProviderAuthMode;
  requiresApiKey?: boolean;
  apiKeyEnv?: string;
  loginHint?: string;
};

export const AGENT_INSTALL_INFO: Record<AgentBackendId, AgentInstallInfo> = {
  cursor: {
    id: 'cursor',
    label: 'Cursor',
    summary:
      'CLI `agent` (Cursor Agent). Mesmo fluxo: instalar/localizar bin + login no terminal.',
    docsUrl: 'https://cursor.com/docs/cli',
    installSteps: [
      'Instale o Cursor Agent CLI: https://cursor.com/docs/cli/installation',
      'Confira: agent --help',
      'Na mesa: Fazer login (ou `agent login` no terminal)',
      'Se a mesa não achar: cole o caminho do agent em Agente → Configurar',
    ],
    verifyCommand: 'agent status',
    binEnvKeys: ['CURSOR_AGENT_BIN', 'AGENT_BIN'],
    defaultBin: 'agent',
    authMode: 'cli',
    loginHint: 'Use Fazer login na mesa ou rode `agent login`.',
  },
  antigravity: {
    id: 'antigravity',
    label: 'Antigravity',
    summary:
      'CLI `agy` (não o app IDE). Mesmo fluxo da mesa: achar bin + login local.',
    docsUrl: 'https://antigravity.google/docs/cli/getting-started',
    installSteps: [
      'O app “Antigravity” NÃO inclui o comando agy',
      'PowerShell: irm https://antigravity.google/cli/install.ps1 | iex',
      'Confira: agy --help',
      'Na mesa: Fazer login (ou rode `agy` no terminal e conclua o Google sign-in)',
      'Se precisar: cole o caminho do agy.exe em Agente → Configurar',
    ],
    verifyCommand: 'agy usage --json',
    binEnvKeys: ['ANTIGRAVITY_BIN', 'AGY_BIN'],
    defaultBin: 'agy',
    authMode: 'cli',
    loginHint: 'Use Fazer login na mesa ou rode `agy` no terminal.',
  },
  'claude-code': {
    id: 'claude-code',
    label: 'Claude Code',
    summary:
      'CLI `claude`. Mesmo fluxo: instalar/localizar bin + login no terminal.',
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code',
    installSteps: [
      'npm i -g @anthropic-ai/claude-code  (ou instalador oficial)',
      'Confira: claude --help',
      'Na mesa: peça “login no Claude” (ou `claude auth login` no terminal)',
      'Se a mesa não achar: cole o caminho do claude.cmd/exe em Configurar',
    ],
    verifyCommand: 'claude auth status',
    binEnvKeys: ['CLAUDE_CODE_BIN', 'CLAUDE_BIN'],
    defaultBin: 'claude',
    authMode: 'cli',
    loginHint: 'Peça “login no Claude” na mesa ou rode `claude auth login`.',
  },
  codex: {
    id: 'codex',
    label: 'Codex',
    summary:
      'CLI `codex`. Mesmo fluxo: instalar/localizar bin + login no terminal.',
    docsUrl: 'https://learn.chatgpt.com/docs/non-interactive-mode',
    installSteps: [
      'npm i -g @openai/codex  (ou pacote oficial atual)',
      'Confira: codex --help',
      'Autentique uma vez no terminal interativo',
      'Se precisar: cole o caminho do codex em Configurar; CODEX_TRUST=1 na 1ª vez no repo',
    ],
    verifyCommand: 'codex --help',
    binEnvKeys: ['CODEX_BIN'],
    defaultBin: 'codex',
    authMode: 'cli',
    loginHint: 'Rode `codex` uma vez no terminal para autenticar.',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama',
    summary:
      'Modelos locais do Ollama. Rodam na sua máquina, sem conta, cota ou outro CLI.',
    docsUrl: 'https://docs.ollama.com',
    installSteps: [
      'Instale e abra o Ollama: https://ollama.com/download',
      'Baixe um modelo com suporte a ferramentas: ollama pull <modelo>',
    ],
    verifyCommand: 'ollama list',
    binEnvKeys: [],
    defaultBin: null,
    authMode: 'none',
  },
};
