/**
 * Eventos NDJSON que mantêm o stream “vivo” sem progresso real
 * (rate limit, hooks, heartbeats). Não devem renovar o stall watchdog —
 * senão Bash/curl eternos nunca disparam o abort.
 */
export function isCliKeepaliveLine(
  stream: 'stdout' | 'stderr',
  line: string,
): boolean {
  if (stream !== 'stdout') return false;
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== 'object') return false;
  const event = parsed as {
    type?: string;
    event?: string;
    subtype?: string;
  };

  const type = (event.type || event.event || '').trim().toLowerCase();
  if (!type) return false;

  if (type === 'rate_limit_event' || type === 'rate_limit') return true;
  if (type === 'heartbeat' || type === 'ping' || type === 'keepalive') {
    return true;
  }
  // Claude Code: system hooks/status (init conta como progresso real).
  if (type === 'system' && event.subtype !== 'init') return true;
  return false;
}
