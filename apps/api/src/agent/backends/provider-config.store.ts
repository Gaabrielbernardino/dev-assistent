import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isAgentBackendId,
  type AgentBackendId,
} from '../backend.js';

export type ProviderConfigEntry = {
  /** Caminho absoluto do CLI (opcional). */
  binPath: string | null;
  /** API key do provider (Cursor / futuro Antigravity SDK). */
  apiKey: string | null;
  updatedAt: string | null;
};

export type ProviderConfigFile = Partial<
  Record<AgentBackendId, ProviderConfigEntry>
>;

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DEV_ASSISTENT_DATA_DIR
  ? path.resolve(process.env.DEV_ASSISTENT_DATA_DIR)
  : path.resolve(moduleDir, '../../../../data');
const dataFile = path.join(dataDir, 'provider-config.json');

function emptyEntry(): ProviderConfigEntry {
  return { binPath: null, apiKey: null, updatedAt: null };
}

function sanitizeEntry(raw: unknown): ProviderConfigEntry {
  if (!raw || typeof raw !== 'object') return emptyEntry();
  const item = raw as ProviderConfigEntry;
  return {
    binPath:
      typeof item.binPath === 'string' && item.binPath.trim()
        ? item.binPath.trim()
        : null,
    apiKey:
      typeof item.apiKey === 'string' && item.apiKey.trim()
        ? item.apiKey.trim()
        : null,
    updatedAt:
      typeof item.updatedAt === 'string' ? item.updatedAt : null,
  };
}

export class ProviderConfigStore {
  async readAll(): Promise<ProviderConfigFile> {
    try {
      const raw = await readFile(dataFile, 'utf8');
      const parsed = JSON.parse(raw) as ProviderConfigFile;
      const out: ProviderConfigFile = {};
      for (const [key, value] of Object.entries(parsed ?? {})) {
        if (!isAgentBackendId(key)) continue;
        out[key] = sanitizeEntry(value);
      }
      return out;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return {};
      throw error;
    }
  }

  async get(id: AgentBackendId): Promise<ProviderConfigEntry> {
    const all = await this.readAll();
    return all[id] ?? emptyEntry();
  }

  async patch(
    id: AgentBackendId,
    patch: {
      binPath?: string | null;
      apiKey?: string | null;
      clearApiKey?: boolean;
    },
  ): Promise<ProviderConfigEntry> {
    const all = await this.readAll();
    const current = all[id] ?? emptyEntry();
    const next: ProviderConfigEntry = {
      binPath:
        patch.binPath !== undefined
          ? patch.binPath?.trim() || null
          : current.binPath,
      apiKey: current.apiKey,
      updatedAt: new Date().toISOString(),
    };
    if (patch.clearApiKey) {
      next.apiKey = null;
    } else if (patch.apiKey !== undefined) {
      next.apiKey = patch.apiKey?.trim() || null;
    }
    all[id] = next;
    await mkdir(dataDir, { recursive: true });
    await writeFile(dataFile, JSON.stringify(all, null, 2), 'utf8');
    return next;
  }
}

export const providerConfigStore = new ProviderConfigStore();

export function maskApiKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}
