import { access } from 'node:fs/promises';
import { constants as fsConstants, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentBackendId } from '../backend.js';
import { resolveBin } from './cli-process.js';
import {
  AGENT_INSTALL_INFO,
  type ProviderAuthMode,
} from './install-info.js';
import {
  probeCliAuthentication,
  type CliAuthProbe,
} from './cli-auth.js';
import {
  maskApiKey,
  providerConfigStore,
} from './provider-config.store.js';
import { listAgentBackends, resolveAgentBackendId } from './registry.js';
import { preferWindowsExecutable } from './spawnable-cli.js';
import { silentExecFile } from './silent-exec.js';

const AUTH_PROBE_TTL_MS = 5 * 60_000;
const authProbeCache = new Map<
  string,
  { at: number; value: CliAuthProbe }
>();

/** Invalida cache após login / mudança de bin. */
export function invalidateCliAuthCache(id?: AgentBackendId): void {
  if (!id) {
    authProbeCache.clear();
    return;
  }
  for (const key of [...authProbeCache.keys()]) {
    if (key.startsWith(`${id}:`)) authProbeCache.delete(key);
  }
}

async function cachedCliAuth(
  id: AgentBackendId,
  resolvedBin: string,
): Promise<CliAuthProbe> {
  const key = `${id}:${resolvedBin}`;
  const hit = authProbeCache.get(key);
  if (hit && Date.now() - hit.at < AUTH_PROBE_TTL_MS) {
    return hit.value;
  }
  const value = await probeCliAuthentication(id, resolvedBin);
  authProbeCache.set(key, { at: Date.now(), value });
  return value;
}

export type AgentLoginAction =
  | {
      kind: 'cli-login';
      label: string;
      utterance: string;
    }
  | {
      kind: 'external';
      label: string;
      url: string;
    };

export type AgentBackendStatus = {
  id: AgentBackendId;
  label: string;
  summary: string;
  docsUrl: string;
  installSteps: string[];
  verifyCommand: string;
  binEnvKeys: string[];
  defaultBin: string | null;
  authMode: ProviderAuthMode;
  requiresApiKey?: boolean;
  apiKeyEnv?: string;
  loginHint?: string;
  supportsModels: boolean;
  ready: boolean;
  installed: boolean;
  resolvedBin: string | null;
  detail: string | null;
  /** Key mascarada se configurada (env ou store). */
  apiKeyMasked: string | null;
  apiKeyConfigured: boolean;
  /** Caminho salvo na mesa (se houver). */
  configuredBinPath: string | null;
  /** CTA de login/credencial quando o agente ainda não está pronto. */
  loginAction: AgentLoginAction | null;
};

function loginActionFor(
  id: AgentBackendId,
  info: {
    authMode: ProviderAuthMode;
    label: string;
    ready: boolean;
    installed: boolean;
  },
): AgentLoginAction | null {
  if (info.ready) return null;
  if (info.authMode === 'cli' && info.installed) {
    if (id === 'claude-code') {
      return {
        kind: 'cli-login',
        label: 'Fazer login',
        utterance: 'login no Claude Code',
      };
    }
    if (id === 'codex') {
      return {
        kind: 'cli-login',
        label: 'Fazer login',
        utterance: 'login no Codex',
      };
    }
    if (id === 'antigravity') {
      return {
        kind: 'cli-login',
        label: 'Fazer login',
        utterance: 'login no Antigravity',
      };
    }
  }
  if (info.authMode === 'apiKey' && id === 'cursor' && !info.ready) {
    return {
      kind: 'external',
      label: 'Obter API key',
      url: 'https://cursor.com/dashboard',
    };
  }
  return null;
}

function homeDir(): string {
  return process.env.USERPROFILE || process.env.HOME || os.homedir();
}

function localAppData(): string {
  return (
    process.env.LOCALAPPDATA ||
    path.join(homeDir(), 'AppData', 'Local')
  );
}

function roamingAppData(): string {
  return (
    process.env.APPDATA ||
    path.join(homeDir(), 'AppData', 'Roaming')
  );
}

function candidatePathsFor(id: AgentBackendId): string[] {
  const home = homeDir();
  const local = localAppData();
  const roaming = roamingAppData();
  const npm = path.join(roaming, 'npm');

  if (id === 'antigravity') {
    return [
      path.join(local, 'agy', 'bin', 'agy.exe'),
      path.join(local, 'agy', 'agy.exe'),
      path.join(home, '.local', 'bin', 'agy.exe'),
      path.join(home, '.local', 'bin', 'agy'),
      path.join(home, '.gemini', 'antigravity-cli', 'bin', 'agy.exe'),
      path.join(local, 'antigravity-cli', 'bin', 'agy.exe'),
    ];
  }

  if (id === 'claude-code') {
    return [
      path.join(npm, 'claude.cmd'),
      path.join(npm, 'claude.exe'),
      path.join(npm, 'claude'),
      path.join(local, 'Programs', 'claude', 'claude.exe'),
      path.join(home, '.local', 'bin', 'claude.exe'),
      path.join(home, '.local', 'bin', 'claude'),
    ];
  }

  if (id === 'codex') {
    return [
      path.join(npm, 'codex.cmd'),
      path.join(npm, 'codex.exe'),
      path.join(npm, 'codex'),
      path.join(local, 'Programs', 'codex', 'codex.exe'),
      path.join(home, '.local', 'bin', 'codex.exe'),
      path.join(home, '.local', 'bin', 'codex'),
    ];
  }

  return [];
}

async function readWindowsUserPathDirs(): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await silentExecFile(
      'reg.exe',
      ['query', 'HKCU\\Environment', '/v', 'Path'],
      { timeoutMs: 4000 },
    );
    const match = stdout.match(/Path\s+REG_\w+\s+(.+)/i);
    const raw = match?.[1]?.trim();
    if (!raw) return [];
    return raw
      .split(';')
      .map((part) =>
        part
          .trim()
          .replace(/%([^%]+)%/g, (_, name: string) => process.env[name] ?? ''),
      )
      .filter(Boolean);
  } catch {
    return [];
  }
}

function antigravityIdePath(): string | null {
  const ide = path.join(
    localAppData(),
    'Programs',
    'antigravity',
    'Antigravity.exe',
  );
  return existsSync(ide) ? ide : null;
}

async function pathLooksExecutable(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function augmentedPathEnv(): Promise<NodeJS.ProcessEnv> {
  const parts = new Set<string>();
  for (const key of ['Path', 'PATH'] as const) {
    const value = process.env[key];
    if (!value) continue;
    for (const part of value.split(path.delimiter)) {
      const trimmed = part.trim();
      if (trimmed) parts.add(trimmed);
    }
  }
  for (const dir of await readWindowsUserPathDirs()) parts.add(dir);
  for (const extra of [
    path.join(homeDir(), '.local', 'bin'),
    path.join(localAppData(), 'agy', 'bin'),
    path.join(roamingAppData(), 'npm'),
  ]) {
    if (existsSync(extra)) parts.add(extra);
  }
  const merged = [...parts].join(path.delimiter);
  return { ...process.env, Path: merged, PATH: merged };
}

function pathExts(): string[] {
  if (process.platform !== 'win32') return [''];
  const raw = process.env.PATHEXT || '.EXE;.CMD;.BAT';
  return raw.split(';').map((item) => item.trim()).filter(Boolean);
}

/** Resolve no PATH sem where.exe (evita flash de console). */
async function resolveFromPathDirs(
  bin: string,
  dirs: string[],
): Promise<string | null> {
  const exts =
    process.platform === 'win32' && !path.extname(bin)
      ? pathExts()
      : [''];
  const found: string[] = [];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${bin}${ext}`);
      if (await pathLooksExecutable(candidate)) found.push(candidate);
    }
  }
  return preferWindowsExecutable(found);
}

async function resolveCommandPath(bin: string): Promise<string | null> {
  if (bin.includes('/') || bin.includes('\\') || path.isAbsolute(bin)) {
    return (await pathLooksExecutable(bin)) ? bin : null;
  }

  const env = await augmentedPathEnv();
  const pathValue = env.Path || env.PATH || '';
  const dirs = pathValue
    .split(path.delimiter)
    .map((part) => part.trim())
    .filter(Boolean);
  const fromWalk = await resolveFromPathDirs(bin, dirs);
  if (fromWalk) return fromWalk;

  // Fallback raro: where/which (já com windowsHide).
  try {
    if (process.platform === 'win32') {
      const { stdout } = await silentExecFile('where.exe', [bin], {
        timeoutMs: 4000,
        env,
      });
      return preferWindowsExecutable(
        stdout.split(/\r?\n/).map((line) => line.trim()),
      );
    }
    const { stdout } = await silentExecFile('which', [bin], {
      timeoutMs: 4000,
      env,
    });
    const first = stdout.trim().split(/\r?\n/)[0]?.trim();
    return first || null;
  } catch {
    return null;
  }
}

async function resolveCliBinary(
  id: AgentBackendId,
  preferredBins: string[],
): Promise<string | null> {
  for (const bin of preferredBins) {
    if (!bin) continue;
    const fromPath = await resolveCommandPath(bin);
    if (fromPath) return fromPath;
  }
  for (const candidate of candidatePathsFor(id)) {
    if (await pathLooksExecutable(candidate)) return candidate;
  }
  return null;
}

export async function resolveProviderApiKey(
  id: AgentBackendId,
): Promise<string | null> {
  const info = AGENT_INSTALL_INFO[id];
  const stored = await providerConfigStore.get(id);
  if (stored.apiKey) return stored.apiKey;
  if (info.apiKeyEnv) {
    const fromEnv = process.env[info.apiKeyEnv]?.trim();
    if (fromEnv) return fromEnv;
  }
  return null;
}

async function probeBackend(
  id: AgentBackendId,
  supportsModels: boolean,
): Promise<AgentBackendStatus> {
  const info = AGENT_INSTALL_INFO[id];
  const stored = await providerConfigStore.get(id);
  const base = {
    ...info,
    supportsModels,
    apiKeyMasked: null as string | null,
    apiKeyConfigured: false,
    configuredBinPath: stored.binPath,
    loginAction: null as AgentLoginAction | null,
  };

  if (info.authMode === 'apiKey') {
    const key = await resolveProviderApiKey(id);
    const ready = Boolean(key);
    return {
      ...base,
      ready,
      installed: ready,
      resolvedBin: null,
      apiKeyConfigured: ready,
      apiKeyMasked: maskApiKey(key),
      detail: ready
        ? `API key configurada (${maskApiKey(key)})`
        : `Configure a API key na mesa (ou ${info.apiKeyEnv} no .env)`,
      loginAction: loginActionFor(id, {
        authMode: info.authMode,
        label: info.label,
        ready,
        installed: ready,
      }),
    };
  }

  const preferred = [
    stored.binPath,
    resolveBin(info.binEnvKeys, ''),
    info.defaultBin,
  ].filter((value): value is string => Boolean(value));

  const resolved = await resolveCliBinary(id, preferred);
  if (resolved) {
    const auth = await cachedCliAuth(id, resolved);
    if (!auth.authenticated) {
      return {
        ...base,
        ready: false,
        installed: true,
        resolvedBin: resolved,
        detail:
          auth.detail ||
          `CLI encontrado, mas falta login. ${info.loginHint ?? ''}`.trim(),
        loginAction: loginActionFor(id, {
          authMode: info.authMode,
          label: info.label,
          ready: false,
          installed: true,
        }),
      };
    }
    return {
      ...base,
      ready: true,
      installed: true,
      resolvedBin: resolved,
      detail: [
        `CLI encontrado: ${resolved}`,
        auth.detail,
        info.loginHint,
      ]
        .filter(Boolean)
        .join(' · '),
      loginAction: null,
    };
  }

  let detail = `CLI “${info.defaultBin}” não encontrado. Instale ou informe o caminho em Configurar.`;
  if (id === 'antigravity') {
    const ide = antigravityIdePath();
    if (ide) {
      detail =
        `App Antigravity detectado, mas o CLI agy falta. Instale o CLI ou cole o caminho do agy.exe.`;
    }
  }

  return {
    ...base,
    ready: false,
    installed: false,
    resolvedBin: info.defaultBin,
    detail,
    loginAction: null,
  };
}

export async function listAgentBackendStatuses(): Promise<{
  backends: AgentBackendStatus[];
  default: AgentBackendId;
}> {
  const listed = listAgentBackends();
  const backends = await Promise.all(
    listed.map((item) => probeBackend(item.id, item.supportsModels)),
  );
  return {
    backends,
    default: resolveAgentBackendId(null),
  };
}

/** Caminho absoluto do CLI quando disponível (para o spawn). */
export async function resolveBackendExecutable(
  id: AgentBackendId,
): Promise<string | null> {
  if (id === 'cursor') return null;
  const info = AGENT_INSTALL_INFO[id];
  const stored = await providerConfigStore.get(id);
  const preferred = [
    stored.binPath,
    resolveBin(info.binEnvKeys, ''),
    info.defaultBin,
  ].filter((value): value is string => Boolean(value));
  return resolveCliBinary(id, preferred);
}
