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
      'SDK Cursor na API. Configure a API key na mesa (ou CURSOR_API_KEY no .env).',
    docsUrl: 'https://cursor.com/docs',
    installSteps: [
      'Crie ou copie uma API key em https://cursor.com/dashboard',
      'Cole a key no seletor Agente → Cursor → Configurar',
      'Ou defina CURSOR_API_KEY no .env e reinicie a API',
    ],
    verifyCommand: 'Agente → Cursor → status “pronto”',
    binEnvKeys: [],
    defaultBin: null,
    authMode: 'apiKey',
    requiresApiKey: true,
    apiKeyEnv: 'CURSOR_API_KEY',
  },
  stub: {
    id: 'stub',
    label: 'Stub (demo)',
    summary:
      'Simula execução sem alterar arquivos. Útil para testar a mesa sem SDK/CLI.',
    docsUrl: 'https://github.com/',
    installSteps: [
      'Nada a instalar — o stub já vem na API',
      'Escolha Stub no seletor Agente da mesa',
    ],
    verifyCommand: 'GET /agent/backends',
    binEnvKeys: [],
    defaultBin: null,
    authMode: 'none',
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
      'Na 1ª vez: agy (login / trust) numa pasta de projeto',
      'Se precisar: cole o caminho do agy.exe em Agente → Configurar',
    ],
    verifyCommand: 'agy --help',
    binEnvKeys: ['ANTIGRAVITY_BIN', 'AGY_BIN'],
    defaultBin: 'agy',
    authMode: 'cli',
    loginHint: 'Rode `agy` uma vez no terminal para autenticar.',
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
      'Faça login uma vez: claude',
      'Se a mesa não achar: cole o caminho do claude.cmd/exe em Configurar',
    ],
    verifyCommand: 'claude --help',
    binEnvKeys: ['CLAUDE_CODE_BIN', 'CLAUDE_BIN'],
    defaultBin: 'claude',
    authMode: 'cli',
    loginHint: 'Rode `claude` uma vez no terminal para autenticar.',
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
};
