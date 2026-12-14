import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

export const DEFAULT_API_HOST = '127.0.0.1';

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*') return null;
  if (trimmed === 'null' || trimmed === 'file://') return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveApiHost(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const host = env.API_HOST?.trim();
  return host || DEFAULT_API_HOST;
}

export function isNullOriginAllowed(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env.API_ALLOW_NULL_ORIGIN?.trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

export function resolveAllowedCorsOrigins(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  const configured = env.API_CORS_ORIGINS?.trim();
  if (configured) {
    const origins = new Set<string>();
    for (const part of configured.split(',')) {
      const normalized = normalizeOrigin(part);
      if (normalized && normalized !== 'null' && normalized !== 'file://') {
        origins.add(normalized);
      }
    }
    return origins;
  }

  const deskPort = Number(env.DESK_PORT || 5173);
  const safeDeskPort =
    Number.isInteger(deskPort) && deskPort > 0 && deskPort <= 65535
      ? deskPort
      : 5173;

  const defaults = new Set<string>([
    `http://127.0.0.1:${safeDeskPort}`,
    `http://localhost:${safeDeskPort}`,
    'http://127.0.0.1:3000',
    'http://localhost:3000',
  ]);

  const startUrl = env.DESKTOP_START_URL?.trim();
  if (startUrl) {
    const normalized = normalizeOrigin(startUrl);
    if (normalized && normalized !== 'null' && normalized !== 'file://') {
      defaults.add(normalized);
    }
  }

  return defaults;
}

export function isOriginAllowed(
  origin: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  // Non-browser requests (Electron main process, curl, internal probes) omit Origin.
  if (!origin) return true;
  const trimmed = origin.trim();
  if (trimmed === 'null' || trimmed === 'file://') {
    return isNullOriginAllowed(env);
  }
  const normalized = normalizeOrigin(trimmed);
  if (!normalized) return false;
  return resolveAllowedCorsOrigins(env).has(normalized);
}

export function createApiCorsOptions(
  env: NodeJS.ProcessEnv = process.env,
): CorsOptions {
  return {
    origin: (origin, callback) => {
      callback(null, isOriginAllowed(origin, env));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept', 'Authorization'],
  };
}
