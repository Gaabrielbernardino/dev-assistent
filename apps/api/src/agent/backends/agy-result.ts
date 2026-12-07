import type { RunTokenUsage } from '../run-usage.js';

export type AgyUsageRaw = {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  total_tokens?: number;
};

export type AgyJsonResult = {
  conversation_id?: string;
  status?: string;
  response?: string;
  duration_seconds?: number;
  num_turns?: number;
  usage?: AgyUsageRaw;
  error?: string;
};

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Extrai o último objeto JSON de stdout (agy --output-format json). */
export function parseAgyJson(stdout: string): AgyJsonResult | null {
  const text = stdout.trim();
  if (!text) return null;

  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as AgyJsonResult;
    }
  } catch {
    // tenta último bloco {...} se houver ruído
  }

  const start = text.lastIndexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as AgyJsonResult;
    }
  } catch {
    return null;
  }
  return null;
}

export function mapAgyUsage(raw: AgyUsageRaw | null | undefined): RunTokenUsage | null {
  if (!raw) return null;
  const inputTokens = asNumber(raw.input_tokens);
  const outputTokens = asNumber(raw.output_tokens);
  const cacheReadTokens = asNumber(raw.cache_read_tokens);
  const cacheWriteTokens = asNumber(raw.cache_write_tokens);
  const reasoningTokens = asNumber(raw.thinking_tokens);
  const totalTokens =
    asNumber(raw.total_tokens) ||
    inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens + reasoningTokens;
  if (totalTokens <= 0) return null;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens,
    reasoningTokens: reasoningTokens > 0 ? reasoningTokens : undefined,
  };
}

export function extractAgySummary(stdout: string, stderr: string): string | null {
  const parsed = parseAgyJson(stdout) || parseAgyJson(stderr);
  if (!parsed) return null;
  const response = typeof parsed.response === 'string' ? parsed.response.trim() : '';
  if (response) return response;
  if (typeof parsed.error === 'string' && parsed.error.trim()) {
    return parsed.error.trim();
  }
  return null;
}

export function extractAgyUsage(stdout: string, stderr: string): RunTokenUsage | null {
  const parsed = parseAgyJson(stdout) || parseAgyJson(stderr);
  return mapAgyUsage(parsed?.usage);
}
