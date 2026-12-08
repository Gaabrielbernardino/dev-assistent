import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAgentBackendId, type AgentBackendId } from '../agent/backend.js';
import type { DeskSession, ModelSelection } from './session.types.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DEV_ASSISTENT_DATA_DIR
  ? path.resolve(process.env.DEV_ASSISTENT_DATA_DIR)
  : path.resolve(moduleDir, '../../../data');
const dataFile = path.join(dataDir, 'session.json');

function sanitizeModelSelection(raw: unknown): ModelSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as ModelSelection;
  if (typeof item.id !== 'string' || !item.id.trim()) return null;
  const params = Array.isArray(item.params)
    ? item.params
        .filter(
          (param) =>
            param &&
            typeof param.id === 'string' &&
            typeof param.value === 'string' &&
            param.id.trim() &&
            param.value.trim(),
        )
        .map((param) => ({
          id: param.id.trim(),
          value: param.value.trim(),
        }))
    : undefined;
  return params && params.length > 0
    ? { id: item.id.trim(), params }
    : { id: item.id.trim() };
}

function sanitizeAgentProvider(raw: unknown): AgentBackendId | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return isAgentBackendId(value) ? value : null;
}

function sanitizeModelSelectionByProvider(
  raw: unknown,
): Partial<Record<AgentBackendId, ModelSelection>> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Partial<Record<AgentBackendId, ModelSelection>> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isAgentBackendId(key)) continue;
    const selection = sanitizeModelSelection(value);
    if (selection) out[key] = selection;
  }
  return Object.keys(out).length > 0 ? out : null;
}

const EMPTY: DeskSession = {
  activeProjectSlug: null,
  activeWorkSessionId: null,
  modelSelection: null,
  modelSelectionByProvider: null,
  agentProvider: null,
  updatedAt: null,
};

export class SessionStore {
  async read(): Promise<DeskSession> {
    try {
      const raw = await readFile(dataFile, 'utf8');
      const parsed = JSON.parse(raw) as DeskSession;
      const agentProvider = sanitizeAgentProvider(parsed.agentProvider);
      const modelSelection = sanitizeModelSelection(parsed.modelSelection);
      let modelSelectionByProvider = sanitizeModelSelectionByProvider(
        parsed.modelSelectionByProvider,
      );
      // Migração: se só há modelSelection atual, seed no provider ativo
      if (
        modelSelection &&
        agentProvider &&
        !modelSelectionByProvider?.[agentProvider]
      ) {
        modelSelectionByProvider = {
          ...(modelSelectionByProvider ?? {}),
          [agentProvider]: modelSelection,
        };
      }
      return {
        activeProjectSlug: parsed.activeProjectSlug ?? null,
        activeWorkSessionId: parsed.activeWorkSessionId ?? null,
        modelSelection,
        modelSelectionByProvider,
        agentProvider,
        updatedAt: parsed.updatedAt ?? null,
      };
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return { ...EMPTY };
      throw error;
    }
  }

  async write(session: DeskSession): Promise<void> {
    await mkdir(dataDir, { recursive: true });
    await writeFile(dataFile, JSON.stringify(session, null, 2), 'utf8');
  }
}
