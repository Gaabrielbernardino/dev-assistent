import { Injectable, Optional } from '@nestjs/common';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../../storage/json-file.store.js';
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

function parseProviderConfig(raw: string): ProviderConfigFile {
  const parsed = JSON.parse(raw) as ProviderConfigFile;
  const out: ProviderConfigFile = {};
  for (const [key, value] of Object.entries(parsed ?? {})) {
    if (!isAgentBackendId(key)) continue;
    out[key] = sanitizeEntry(value);
  }
  return out;
}

@Injectable()
export class ProviderConfigStore {
  private readonly file: JsonFileStore<ProviderConfigFile>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<ProviderConfigFile>({
      filename: 'provider-config.json',
      defaultValue: () => ({}),
      parse: parseProviderConfig,
    });
  }

  readAll(): Promise<ProviderConfigFile> {
    return this.file.read();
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
    let saved = emptyEntry();
    await this.file.update((all) => {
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
      saved = next;
      return { ...all, [id]: next };
    });
    return saved;
  }
}

export const providerConfigStore = new ProviderConfigStore();

export function maskApiKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}
