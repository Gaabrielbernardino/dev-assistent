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
