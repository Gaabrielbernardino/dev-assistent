import type { AgentBackendId } from '../backend.js';
import { toSpawnableCli } from './spawnable-cli.js';
import { silentExecSpawnable } from './silent-exec.js';

/**
 * Overlay para spawn: remove CURSOR_API_KEY / GROK_BUILD_API_KEY do env do
 * filho. Sem isso o CLI `agent` ignora o login OAuth e falha com
 * “Not logged in: Cursor rejected the API key”.
 * (`undefined` = apagar após o merge em envForSpawnable / headlessCliEnv)
 */
export function envWithoutCursorApiKey(): NodeJS.ProcessEnv {
  return {
    CURSOR_API_KEY: undefined,
    GROK_BUILD_API_KEY: undefined,
  };
}

export type CliAuthProbe = {
  authenticated: boolean;
  detail: string | null;
};

async function runCapture(
  resolved: string,
  args: string[],
  timeoutMs = 10_000,
  env?: NodeJS.ProcessEnv,
): Promise<{ text: string; code: number | null }> {
  const spawnable = toSpawnableCli(resolved, args);
  const result = await silentExecSpawnable(spawnable, {
    timeoutMs,
    maxBuffer: 2_000_000,
    env,
  });
  return {
    text: `${result.stdout}\n${result.stderr}`.trim(),
    code: result.code,
  };
}

function firstJsonObject(text: string): unknown | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  try {
    // Prefer first complete object (tolerates trailing noise).
    const slice = text.slice(start);
    const parsed = JSON.parse(slice) as unknown;
    return parsed;
  } catch {
    const end = text.lastIndexOf('}');
    if (end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1)) as unknown;
    } catch {
      return null;
    }
  }
}

export function parseClaudeAuthStatus(text: string): CliAuthProbe {
  const raw = firstJsonObject(text);
  if (!raw || typeof raw !== 'object') {
    return { authenticated: false, detail: 'auth status ilegível' };
  }
  const row = raw as { loggedIn?: boolean; authMethod?: string };
  if (row.loggedIn === true) {
    return {
      authenticated: true,
      detail: row.authMethod ? `login: ${row.authMethod}` : 'autenticado',
    };
  }
  if (row.loggedIn === false) {
    return {
      authenticated: false,
      detail: 'CLI instalado, mas sem login — rode `claude auth login`',
    };
  }
  return { authenticated: false, detail: 'auth status desconhecido' };
}

export function parseCodexAuthProbe(text: string): CliAuthProbe {
  const raw = firstJsonObject(text);
  const checks =
    raw && typeof raw === 'object'
      ? (raw as { checks?: Record<string, unknown> }).checks
      : undefined;
  const auth = checks?.['auth.credentials'] as
    | {
        status?: string;
        summary?: string;
        details?: Record<string, unknown>;
      }
    | undefined;
  const modeRaw = String(
    auth?.details?.['stored auth mode'] ??
      auth?.details?.auth_mode ??
      '',
  ).toLowerCase();
  if (modeRaw.includes('chatgpt') || modeRaw.includes('api')) {
    return {
      authenticated: true,
      detail: auth?.summary || `auth ${modeRaw.includes('chatgpt') ? 'chatgpt' : 'api'}`,
    };
  }
  if (
    auth?.status === 'error' ||
    /not (logged|signed) in|no auth|missing|unauthor/i.test(
      `${auth?.summary ?? ''} ${text}`,
    )
  ) {
    return {
      authenticated: false,
      detail: 'CLI instalado, mas sem login — rode `codex login`',
    };
  }
  return {
    authenticated: false,
    detail: 'CLI instalado, mas login não confirmado — rode `codex login`',
  };
}

/**
 * `agent status` / `agent about` — login do Cursor Agent CLI.
 * Aceita JSON (`loggedIn`) ou texto (“Logged in as …”).
 */
export function parseCursorAgentAuthProbe(text: string): CliAuthProbe {
  const raw = firstJsonObject(text);
  if (raw && typeof raw === 'object') {
    const row = raw as {
      loggedIn?: boolean;
      authenticated?: boolean;
      email?: string;
      user?: string | { email?: string };
    };
    if (row.loggedIn === true || row.authenticated === true) {
      const who =
        row.email ||
        (typeof row.user === 'string' ? row.user : row.user?.email) ||
        null;
      return {
        authenticated: true,
        detail: who ? `login: ${who}` : 'autenticado',
      };
    }
    if (row.loggedIn === false || row.authenticated === false) {
      return {
        authenticated: false,
        detail: 'CLI instalado, mas sem login — rode `agent login`',
      };
    }
  }

  // Positivo primeiro: "√ Logged in as …" / "Logged in as …"
  // (não deixar o negativo “Not logged in” confundir frases positivas).
  const loggedInMatch = text.match(
    /(?:^|[^\w])(?:√|✔|✓)?\s*(?:logged|signed|authenticated)\s+in\s+as\s+(\S+)/im,
  );
  if (loggedInMatch) {
    return {
      authenticated: true,
      detail: `login: ${loggedInMatch[1]}`,
    };
  }

  const emailMatch = text.match(/User Email\s+(\S+@\S+)/i);
  if (emailMatch && /subscription tier|cli version/i.test(text)) {
    return {
      authenticated: true,
      detail: `login: ${emailMatch[1]}`,
    };
  }

  if (
    /(?:^|[^\w])not (?:logged|signed) in\b|please (?:log|sign) in\b|unauthor|authentication required/i.test(
      text,
    )
  ) {
    return {
      authenticated: false,
      detail: 'CLI instalado, mas sem login — rode `agent login`',
    };
  }

  return {
    authenticated: false,
    detail: 'CLI instalado, mas login não confirmado — rode `agent login`',
  };
}

/** `agy usage --json` — sem login: "Please sign in…"; com login: status SUCCESS + groups. */
export function parseAgyUsageAuthProbe(text: string): CliAuthProbe {
  const lower = text.toLowerCase();
  if (
    /please sign in|not signed in|sign in to view|launch the cli without arguments to sign in/i.test(
      text,
    )
  ) {
    return {
      authenticated: false,
      detail:
        'CLI instalado, mas sem login — use Fazer login (ou `agy` no terminal)',
    };
  }
  const raw = firstJsonObject(text);
  if (raw && typeof raw === 'object') {
    const row = raw as {
      status?: string;
      command?: { name?: string; data?: { groups?: unknown[] } };
    };
    if (
      String(row.status || '').toUpperCase() === 'SUCCESS' &&
      Array.isArray(row.command?.data?.groups)
    ) {
      return { authenticated: true, detail: 'login: agy usage ok' };
    }
  }
  if (/remaining_fraction|"groups"\s*:/.test(text)) {
    return { authenticated: true, detail: 'login: agy usage ok' };
  }
  if (/unauthor|forbidden|401|403/.test(lower)) {
    return {
      authenticated: false,
      detail:
        'CLI instalado, mas sem login — use Fazer login (ou `agy` no terminal)',
    };
  }
  return {
    authenticated: false,
    detail: 'CLI instalado, mas login não confirmado — use Fazer login',
  };
}

/**
 * Verifica autenticação real do CLI (não só binário no PATH).
 */
export async function probeCliAuthentication(
  id: AgentBackendId,
  resolvedBin: string,
): Promise<CliAuthProbe> {
  if (id === 'claude-code') {
    const { text } = await runCapture(resolvedBin, ['auth', 'status'], 8_000);
    return parseClaudeAuthStatus(text);
  }
  if (id === 'codex') {
    const { text } = await runCapture(
      resolvedBin,
      ['doctor', '--json'],
      12_000,
    );
    return parseCodexAuthProbe(text);
  }
  if (id === 'antigravity') {
    const { text } = await runCapture(resolvedBin, ['usage', '--json'], 12_000);
    return parseAgyUsageAuthProbe(text);
  }
  if (id === 'cursor') {
    const env = envWithoutCursorApiKey();
    for (const args of [['status'], ['whoami'], ['about']] as string[][]) {
      const { text, code } = await runCapture(resolvedBin, args, 8_000, env);
      const probe = parseCursorAgentAuthProbe(text);
      if (probe.authenticated) return probe;
      if (
        /(?:^|[^\w])not (?:logged|signed) in\b|please (?:log|sign) in\b|authentication required/i.test(
          text,
        )
      ) {
        // Key inválida no env: trate como “falta login CLI”, não como auth ok.
        if (/rejected the api key|CURSOR_API_KEY/i.test(text)) {
          return {
            authenticated: false,
            detail:
              'CLI rejeitou CURSOR_API_KEY do .env — remova a key ou rode `agent login` / `grok login`',
          };
        }
        return probe;
      }
      if (
        code !== 0 &&
        /unknown|unrecognized|invalid|usage:|help/i.test(text)
      ) {
        continue;
      }
      if (text.trim() && !/usage:|help/i.test(text)) {
        return probe;
      }
    }
    return {
      authenticated: false,
      detail: 'CLI instalado, mas login não confirmado — rode `agent login`',
    };
  }
  return { authenticated: true, detail: null };
}
