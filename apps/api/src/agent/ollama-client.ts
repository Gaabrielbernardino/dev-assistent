import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { CursorModelInfo } from './cursor-models.js';
import { ensureOllamaServer, resetOllamaAutostart } from './ollama-server.js';

const DEFAULT_PORT = '11434';
/** Curto: esta sonda roda a cada envio de solicitação. */
const LIST_TIMEOUT_MS = 1_500;
/** No Windows, conectar em porta fechada demora ~2s; evita repetir a cada poll. */
const MISS_TTL_MS = 12_000;

/**
 * O padrão do Ollama (4096) corta o prompt e o histórico das ferramentas.
 */
export const DEFAULT_OLLAMA_NUM_CTX = 32_768;
export const MIN_OLLAMA_NUM_CTX = 16_384;

/** Modelos derivados criados pela mesa (ocultos). */
const ALIAS_NAMESPACE = 'dev-assistant/';

type OllamaTag = {
  name?: string;
  capabilities?: string[];
  remote_host?: string;
  details?: { parameter_size?: string; context_length?: number };
};

export type OllamaProbe = {
  running: boolean;
  /** Modelos locais que aceitam ferramentas e têm contexto suficiente. */
  models: CursorModelInfo[];
};

let lastMissAt = 0;

export function invalidateOllamaProbe(): void {
  lastMissAt = 0;
  resetOllamaAutostart();
}

/** Endereço do servidor; aceita os formatos de `OLLAMA_HOST`. */
export function ollamaBaseUrl(
  raw: string | undefined = process.env.OLLAMA_HOST,
): string {
  const value = raw?.trim();
  const fallback = `http://127.0.0.1:${DEFAULT_PORT}`;
  if (!value) return fallback;
  const hasScheme = /^https?:\/\//i.test(value);
  try {
    const url = new URL(hasScheme ? value : `http://${value}`);
    // 0.0.0.0 é endereço de escuta do servidor, não de conexão.
    const host = url.hostname === '0.0.0.0' ? '127.0.0.1' : url.hostname;
    const port = url.port || (hasScheme ? '' : DEFAULT_PORT);
    return `${url.protocol}//${host}${port ? `:${port}` : ''}`;
  } catch {
    return fallback;
  }
}

export function resolveOllamaNumCtx(
  raw: string | undefined = process.env.OLLAMA_NUM_CTX,
): number {
  const parsed = Number(raw?.trim());
  return Number.isFinite(parsed) && parsed >= MIN_OLLAMA_NUM_CTX
    ? Math.floor(parsed)
    : DEFAULT_OLLAMA_NUM_CTX;
}

export function parseOllamaTags(payload: unknown): CursorModelInfo[] {
  const rows = (payload as { models?: OllamaTag[] } | null)?.models;
  if (!Array.isArray(rows)) return [];
  const models: CursorModelInfo[] = [];
  for (const row of rows) {
    const id = row.name?.trim();
    if (!id || id.startsWith(ALIAS_NAMESPACE)) continue;
    // Modelos “cloud” do Ollama rodam fora da máquina.
    if (row.remote_host) continue;
    // Versões antigas do Ollama não informam capabilities/contexto: mantém.
    if (row.capabilities && !row.capabilities.includes('tools')) continue;
    const context = row.details?.context_length;
    if (context && context < MIN_OLLAMA_NUM_CTX) continue;
    const size = row.details?.parameter_size?.trim();
    models.push({ id, displayName: size ? `${id} (${size})` : id });
  }
  return models;
}

/** Lista os modelos, iniciando o servidor local se ele estiver fechado. */
async function fetchTags(): Promise<Response> {
  const get = () =>
    fetch(`${ollamaBaseUrl()}/api/tags`, {
      signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
    });
  try {
    return await get();
  } catch (error) {
    if (!(await ensureOllamaServer(ollamaBaseUrl()))) throw error;
    return get();
  }
}

export async function probeOllama(): Promise<OllamaProbe> {
  if (Date.now() - lastMissAt < MISS_TTL_MS) {
    return { running: false, models: [] };
  }
  try {
    const response = await fetchTags();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { running: true, models: parseOllamaTags(await response.json()) };
  } catch {
    lastMissAt = Date.now();
    return { running: false, models: [] };
  }
}

/**
 * Cria (ou atualiza) uma cópia do modelo com `num_ctx` fixo, para CLIs que
 * não deixam escolher o contexto. Reaproveita os pesos, sem novo download.
 */
export async function ensureOllamaContextModel(
  model: string,
  numCtx: number,
  signal?: AbortSignal,
): Promise<string> {
  const alias = ollamaContextAlias(model, numCtx);
  const response = await fetch(`${ollamaBaseUrl()}/api/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: alias,
      from: model,
      parameters: { num_ctx: numCtx },
      stream: false,
    }),
    signal,
  });
  if (!response.ok) {
    throw new Error((await response.text()).slice(0, 300));
  }
  return alias;
}

export function ollamaContextAlias(model: string, numCtx: number): string {
  const flat = model.replaceAll('/', '-');
  const tagged = flat.includes(':') ? flat : `${flat}:latest`;
  return `${ALIAS_NAMESPACE}${tagged}-ctx${numCtx}`;
}

export type OllamaToolCall = {
  function: { name: string; arguments?: Record<string, unknown> };
};

export type OllamaMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  thinking?: string;
  tool_calls?: OllamaToolCall[];
  tool_name?: string;
};

export type OllamaChatReply = {
  message: OllamaMessage;
  inputTokens: number;
  outputTokens: number;
};

type OllamaChatChunk = {
  message?: Partial<OllamaMessage>;
  error?: string;
  done?: boolean;
  prompt_eval_count?: number;
  eval_count?: number;
};

/**
 * `POST /api/chat` em stream. Usa `node:http` porque o `fetch` desiste após
 * 5 min sem resposta, e a carga de um modelo grande pode passar disso.
 */
export function streamOllamaChat(input: {
  model: string;
  numCtx: number;
  messages: OllamaMessage[];
  tools: unknown[];
  signal: AbortSignal;
  onChunk: (content: string) => void;
}): Promise<OllamaChatReply> {
  const url = new URL(`${ollamaBaseUrl()}/api/chat`);
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const body = JSON.stringify({
    model: input.model,
    messages: input.messages,
    tools: input.tools,
    stream: true,
    options: { num_ctx: input.numCtx },
  });

  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        signal: input.signal,
      },
      (response) => {
        const message: OllamaMessage = { role: 'assistant', content: '' };
        let inputTokens = 0;
        let outputTokens = 0;
        let done = false;
        let buffer = '';

        const consume = (line: string) => {
          if (!line.trim()) return;
          const chunk = JSON.parse(line) as OllamaChatChunk;
          if (chunk.error) throw new Error(chunk.error);
          const content = chunk.message?.content ?? '';
          message.content += content;
          if (chunk.message?.thinking) {
            message.thinking = (message.thinking ?? '') + chunk.message.thinking;
          }
          if (chunk.message?.tool_calls?.length) {
            message.tool_calls = [
              ...(message.tool_calls ?? []),
              ...chunk.message.tool_calls,
            ];
          }
          if (chunk.done) {
            done = true;
            inputTokens = chunk.prompt_eval_count ?? 0;
            outputTokens = chunk.eval_count ?? 0;
          }
          input.onChunk(content);
        };

        const fail = (error: unknown) => {
          reject(error instanceof Error ? error : new Error(String(error)));
          req.destroy();
        };

        response.setEncoding('utf8');
        response.on('data', (data: string) => {
          buffer += data;
          if (response.statusCode !== 200) return;
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          try {
            lines.forEach(consume);
          } catch (error) {
            fail(error);
          }
        });
        response.on('error', fail);
        response.on('end', () => {
          if (response.statusCode !== 200) {
            fail(buffer.slice(0, 300) || `HTTP ${response.statusCode}`);
            return;
          }
          try {
            consume(buffer);
            if (!done) throw new Error('Resposta interrompida pelo Ollama.');
            resolve({ message, inputTokens, outputTokens });
          } catch (error) {
            fail(error);
          }
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
