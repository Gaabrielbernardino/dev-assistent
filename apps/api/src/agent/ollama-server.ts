/**
 * Inicia o `ollama serve` quando a mesa precisa do Ollama e ele está fechado.
 * Só encerra o processo que a própria mesa iniciou.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { killProcessTree } from './backends/kill-process-tree.js';

const START_TIMEOUT_MS = 10_000;
const PING_TIMEOUT_MS = 1_000;
const POLL_MS = 250;
/** Depois de uma falha, não tenta de novo a cada poll de status. */
const RETRY_AFTER_MS = 60_000;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

let child: ChildProcess | null = null;
let starting: Promise<boolean> | null = null;
let lastFailureAt = 0;

/** O botão “Atualizar” tenta iniciar de novo na hora. */
export function resetOllamaAutostart(): void {
  lastFailureAt = 0;
}

/** Instaladores padrão; senão, o que estiver no PATH. */
function ollamaExecutable(): string {
  const configured = process.env.OLLAMA_BIN?.trim();
  if (configured) return configured;
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(
            process.env.LOCALAPPDATA ?? '',
            'Programs',
            'Ollama',
            'ollama.exe',
          ),
        ]
      : [
          '/usr/local/bin/ollama',
          '/opt/homebrew/bin/ollama',
          '/Applications/Ollama.app/Contents/Resources/ollama',
        ];
  return candidates.find((candidate) => existsSync(candidate)) ?? 'ollama';
}

async function isUp(baseUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/api/version`, {
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function start(baseUrl: string, host: string): Promise<boolean> {
  if (await isUp(baseUrl)) return true;

  let exited = false;
  const proc = spawn(ollamaExecutable(), ['serve'], {
    // Fora da pasta do app, para não travar a atualização.
    cwd: homedir(),
    env: { ...process.env, OLLAMA_HOST: host },
    stdio: 'ignore',
    windowsHide: true,
  });
  const onGone = () => {
    exited = true;
    if (child === proc) child = null;
  };
  proc.once('error', onGone);
  proc.once('exit', onGone);
  proc.unref();
  child = proc;

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!exited && Date.now() < deadline) {
    if (await isUp(baseUrl)) return true;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  stopOllamaServer();
  // Pode ter saído porque outro Ollama ocupou a porta nesse meio-tempo.
  return isUp(baseUrl);
}

/** `true` se o servidor responde (já estava aberto ou foi iniciado agora). */
export function ensureOllamaServer(baseUrl: string): Promise<boolean> {
  const url = new URL(baseUrl);
  // Servidor em outra máquina (ou autostart desligado): não há o que iniciar.
  if (
    process.env.OLLAMA_AUTOSTART?.trim() === '0' ||
    url.protocol !== 'http:' ||
    !LOCAL_HOSTS.includes(url.hostname) ||
    Date.now() - lastFailureAt < RETRY_AFTER_MS
  ) {
    return Promise.resolve(false);
  }
  starting ??= start(baseUrl, url.host)
    .then((ok) => {
      if (!ok) lastFailureAt = Date.now();
      return ok;
    })
    .finally(() => {
      starting = null;
    });
  return starting;
}

export function stopOllamaServer(): void {
  if (!child) return;
  killProcessTree(child.pid, 'SIGTERM');
  child = null;
}

process.once('exit', stopOllamaServer);
process.once('SIGTERM', stopOllamaServer);
process.once('SIGINT', stopOllamaServer);
