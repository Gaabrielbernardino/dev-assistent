/**
 * Headless na mesa: skip de permissões do CLI ligado por padrão
 * (a mesa já confirma alto impacto). Desliga com `=0` / `false`.
 */
export function cliSkipPermissionsEnabled(
  envValue: string | undefined = process.env.AGENT_CLI_SKIP_PERMISSIONS,
): boolean {
  const raw = envValue?.trim();
  if (raw === undefined || raw === '') return true;
  return raw !== '0' && raw.toLowerCase() !== 'false';
}

/**
 * Somente leitura (sub-agents). Claude Code: modo `default` (sem prompt, o que
 * não está liberado é negado em headless) + allow só de leitura + deny de escrita/shell.
 * Ignora `CLAUDE_CODE_PERMISSION_MODE` / bypass: sub-agent nunca edita.
 */
export const CLAUDE_READ_ONLY_ALLOWED_TOOLS = 'Read,Grep,Glob,LS';
export const CLAUDE_READ_ONLY_DENIED_TOOLS =
  'Edit,Write,MultiEdit,NotebookEdit,Bash';

export function claudePermissionArgs(
  readOnly: boolean | undefined,
  permissionMode: string,
): string[] {
  if (!readOnly) return ['--permission-mode', permissionMode];
  return [
    '--permission-mode',
    'default',
    '--allowedTools',
    CLAUDE_READ_ONLY_ALLOWED_TOOLS,
    '--disallowedTools',
    CLAUDE_READ_ONLY_DENIED_TOOLS,
  ];
}

/** Codex: somente leitura sempre vence `CODEX_SANDBOX` / skip de permissões. */
export function codexSandboxMode(
  readOnly: boolean | undefined,
  configured: string,
): string {
  return readOnly ? 'read-only' : configured;
}

/**
 * Só mensagens claras de espera interativa — NÃO a palavra solta "permission"
 * (stream-json do agy/Claude traz campos `permission*` e gerava falso positivo
 * “aguardando você” sem nada para aprovar na mesa).
 */
const CLI_PERMISSION_WAIT_RE = [
  /\bbash exige aprovação\b/i,
  /\bexig(?:e|indo) aprovação\b/i,
  /\baguardando (?:sua )?aprovação\b/i,
  /\bwaiting for (?:your )?(?:approval|confirmation)\b/i,
  /\brequires?\s+approval\b/i,
  /\bpermission (?:denied|required|request|prompt)\b/i,
  /\bneeds?\s+(?:your\s+)?permission\b/i,
  /\bdo you want to (?:allow|approve|run)\b/i,
];

export function looksLikeCliPermissionWait(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  // NDJSON / payloads de ferramenta: nunca tratar como prompt de aprovação.
  if (value.startsWith('{') || value.startsWith('[')) return false;
  return CLI_PERMISSION_WAIT_RE.some((pattern) => pattern.test(value));
}
