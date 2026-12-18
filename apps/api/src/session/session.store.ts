import { Injectable, Optional } from '@nestjs/common';
import { isAgentBackendId, type AgentBackendId } from '../agent/backend.js';
import {
  DEFAULT_ROUTING_MODE,
  DEFAULT_ROUTING_PREFERENCE,
  isRoutingMode,
  isRoutingPreference,
} from '../agent/model-routing.js';
import {
  JsonFileStore,
  JsonFileStoreFactory,
} from '../storage/json-file.store.js';
import type { DeskSession, ModelSelection } from './session.types.js';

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
  routingMode: DEFAULT_ROUTING_MODE,
  routingPreference: DEFAULT_ROUTING_PREFERENCE,
  updatedAt: null,
};

function parseSession(raw: string): DeskSession {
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
    routingMode: isRoutingMode(parsed.routingMode)
      ? parsed.routingMode
      : DEFAULT_ROUTING_MODE,
    routingPreference: isRoutingPreference(parsed.routingPreference)
      ? parsed.routingPreference
      : DEFAULT_ROUTING_PREFERENCE,
    updatedAt: parsed.updatedAt ?? null,
  };
}

@Injectable()
export class SessionStore {
  private readonly file: JsonFileStore<DeskSession>;

  constructor(
    @Optional() factory: JsonFileStoreFactory = new JsonFileStoreFactory(),
  ) {
    this.file = factory.create<DeskSession>({
      filename: 'session.json',
      defaultValue: () => ({ ...EMPTY }),
      parse: parseSession,
    });
  }

  read(): Promise<DeskSession> {
    return this.file.read();
  }

  write(session: DeskSession): Promise<void> {
    return this.file.write(session);
  }

  update(
    mutator: (session: DeskSession) => DeskSession | Promise<DeskSession>,
  ): Promise<DeskSession> {
    return this.file.update(mutator);
  }
}
