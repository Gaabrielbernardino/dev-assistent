/** Silêncio sem eventos de stream → abort (bug conhecido do SDK em `edit`). */
export const DEFAULT_STALL_ABORT_MS = 90_000;
export const STALL_CHECK_EVERY_MS = 5_000;

/**
 * CLIs headless: abortam após silêncio longo para não parecer “travado”.
 * Mais folgado que o Cursor (menos stream intermediário em alguns modos).
 */
export const DEFAULT_CLI_STALL_ABORT_MS = 180_000;
/** Aprovação interativa em headless: falha cedo com fallback claro. */
export const DEFAULT_CLI_PERMISSION_STALL_MS = 45_000;
export const CLI_STALL_CHECK_EVERY_MS = 5_000;
export const CLI_HEARTBEAT_EVERY_MS = 8_000;
/** Após este silêncio, o heartbeat muda a fase (usuário vê status real). */
export const CLI_SILENCE_HINT_MS = 20_000;
/**
 * Teto absoluto de wall-clock por solicitação CLI (além do stall por silêncio).
 * Evita “Em execução” eterno se o agente emitir keepalives sem avançar.
 */
export const DEFAULT_CLI_MAX_RUN_MS = 45 * 60_000;

export function resolveStallAbortMs(
  envValue: string | undefined = process.env.CURSOR_STALL_ABORT_MS,
): number {
  const parsed = Number(envValue);
  if (Number.isFinite(parsed) && parsed >= 30_000) {
    return Math.floor(parsed);
  }
  return DEFAULT_STALL_ABORT_MS;
}

export function resolveCliStallAbortMs(
  envValue: string | undefined = process.env.CLI_STALL_ABORT_MS,
): number {
  const raw = envValue?.trim();
  if (raw === '0' || raw?.toLowerCase() === 'off') return 0;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 30_000) {
    return Math.floor(parsed);
  }
  return DEFAULT_CLI_STALL_ABORT_MS;
}

export function resolveCliMaxRunMs(
  envValue: string | undefined = process.env.CLI_MAX_RUN_MS,
): number {
  const raw = envValue?.trim();
  if (raw === '0' || raw?.toLowerCase() === 'off') return 0;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 60_000) {
    return Math.floor(parsed);
  }
  return DEFAULT_CLI_MAX_RUN_MS;
}

export function shouldAbortForStall(
  lastActivityAtMs: number,
  nowMs: number,
  abortAfterMs: number,
): boolean {
  if (abortAfterMs <= 0) return false;
  return nowMs - lastActivityAtMs >= abortAfterMs;
}

export function stallAbortMessage(abortAfterMs: number): string {
  const seconds = Math.round(abortAfterMs / 1000);
  return (
    `Agente sem sinais por ${seconds}s — execução interrompida automaticamente. ` +
    `Isso costuma ser um travamento do Cursor SDK na ferramenta edit. ` +
    `Reenvie a solicitação; se repetir, evite pasta no OneDrive.`
  );
}

export function cliStallAbortMessage(
  abortAfterMs: number,
  label = 'CLI',
): string {
  const seconds = Math.round(abortAfterMs / 1000);
  return (
    `${label} ficou sem novos sinais por ${seconds}s — execução interrompida automaticamente. ` +
    `Isso evita a mesa parecer travada (ex.: CLI à espera de aprovação sem TTY). ` +
    `Reenvie a solicitação; se repetir, confira AGENT_CLI_SKIP_PERMISSIONS e o login do agente.`
  );
}

export function cliPermissionStallMessage(label = 'CLI'): string {
  return (
    `${label} pediu aprovação interativa em modo headless e foi interrompido. ` +
    `A mesa já confirma alto impacto — deixe AGENT_CLI_SKIP_PERMISSIONS ligado ` +
    `(ou CLAUDE_CODE_PERMISSION_MODE=bypassPermissions) e reenvie a solicitação.`
  );
}

export function cliMaxRunAbortMessage(
  maxRunMs: number,
  label = 'CLI',
): string {
  const minutes = Math.round(maxRunMs / 60_000);
  return (
    `${label} passou de ${minutes} min sem concluir — execução interrompida automaticamente. ` +
    `Isso evita a mesa ficar presa em “Em execução” (ex.: espera por localhost ou shell filho). ` +
    `Reenvie a solicitação com um escopo menor; se precisar de mais tempo, suba CLI_MAX_RUN_MS.`
  );
}
