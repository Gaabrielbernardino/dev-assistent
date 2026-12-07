/** Silêncio sem eventos de stream → abort (bug conhecido do SDK em `edit`). */
export const DEFAULT_STALL_ABORT_MS = 90_000;
export const STALL_CHECK_EVERY_MS = 5_000;

export function resolveStallAbortMs(
  envValue: string | undefined = process.env.CURSOR_STALL_ABORT_MS,
): number {
  const parsed = Number(envValue);
  if (Number.isFinite(parsed) && parsed >= 30_000) {
    return Math.floor(parsed);
  }
  return DEFAULT_STALL_ABORT_MS;
}

export function shouldAbortForStall(
  lastActivityAtMs: number,
  nowMs: number,
  abortAfterMs: number,
): boolean {
  return nowMs - lastActivityAtMs >= abortAfterMs;
}

export function stallAbortMessage(abortAfterMs: number): string {
  const seconds = Math.round(abortAfterMs / 1000);
  return (
    `Agente sem sinais por ${seconds}s — execução interrompida automaticamente. ` +
    `Isso costuma ser um travamento do Cursor SDK na ferramenta edit. ` +
    `Reenvie o pedido; se repetir, evite pasta no OneDrive.`
  );
}
