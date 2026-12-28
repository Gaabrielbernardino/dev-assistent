/**
 * Ferramentas do executor de modelos locais. Arquivos ficam presos à pasta do
 * projeto; comandos de shell não têm sandbox do SO (ver `blockedCommandReason`).
 */
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { killProcessTree } from './backends/kill-process-tree.js';

export type OllamaToolContext = {
  root: string;
  /** Arquivos fora do projeto que podem ser lidos (anexos da solicitação). */
  readablePaths: string[];
  allowCommands: boolean;
  allowCommit: boolean;
  /** Limite de caracteres devolvidos ao modelo por chamada. */
  maxOutputChars: number;
  signal: AbortSignal;
};

const COMMAND_TIMEOUT_MS = 120_000;
const MAX_LIST_ENTRIES = 400;
const MAX_SEARCH_MATCHES = 100;
const MAX_SEARCH_FILE_BYTES = 1_000_000;
const SKIPPED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  'coverage',
]);

function tool(
  name: string,
  description: string,
  properties: Record<string, { type: string; description: string }>,
  required: string[],
) {
  return {
    type: 'function' as const,
    function: {
      name,
      description,
      parameters: { type: 'object', properties, required },
    },
  };
}

const PATH_ARG = {
  type: 'string',
  description: 'Caminho relativo à raiz do projeto',
};

export function ollamaToolDefinitions(allowCommands: boolean) {
  const tools = [
    tool(
      'list_files',
      'Lista os arquivos de uma pasta, recursivamente.',
      { path: PATH_ARG },
      [],
    ),
    tool(
      'read_file',
      'Lê um arquivo de texto. Use offset/limit em arquivos grandes.',
      {
        path: PATH_ARG,
        offset: { type: 'integer', description: 'Primeira linha (começa em 1)' },
        limit: { type: 'integer', description: 'Quantidade de linhas' },
      },
      ['path'],
    ),
    tool(
      'search',
      'Procura uma expressão regular no conteúdo dos arquivos.',
      {
        pattern: { type: 'string', description: 'Expressão regular' },
        path: PATH_ARG,
      },
      ['pattern'],
    ),
    tool(
      'write_file',
      'Cria ou sobrescreve um arquivo com o conteúdo completo.',
      {
        path: PATH_ARG,
        content: { type: 'string', description: 'Conteúdo completo' },
      },
      ['path', 'content'],
    ),
    tool(
      'edit_file',
      'Troca um trecho exato e único de um arquivo existente. Leia o arquivo antes.',
      {
        path: PATH_ARG,
        old_text: { type: 'string', description: 'Trecho atual, exato' },
        new_text: { type: 'string', description: 'Trecho novo' },
      },
      ['path', 'old_text', 'new_text'],
    ),
  ];
  if (allowCommands) {
    tools.push(
      tool(
        'run_command',
        `Roda um comando não interativo na raiz do projeto (${process.platform === 'win32' ? 'Windows cmd.exe' : 'sh'}). Limite de 2 minutos.`,
        { command: { type: 'string', description: 'Comando completo' } },
        ['command'],
      ),
    );
  }
  return tools;
}

/** Barreira de melhor esforço para ações que a mesa confirma à parte. */
export function blockedCommandReason(
  command: string,
  allowCommit: boolean,
): string | null {
  const git = /\bgit\b[^&|;\n]*?\s(push|merge|rebase|commit)\b/i.exec(command);
  if (!git) return null;
  if (git[1].toLowerCase() === 'commit' && allowCommit) return null;
  return `git ${git[1]} exige confirmação na mesa. Deixe as mudanças no working tree.`;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

/** Resolve links do ancestral existente, para não escapar por symlink/junction. */
async function realTarget(target: string): Promise<string> {
  const missing: string[] = [];
  let current = target;
  for (;;) {
    try {
      return path.join(await realpath(current), ...missing);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return target;
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
}

export async function resolveProjectPath(
  root: string,
  requested: string,
): Promise<string> {
  const realRoot = await realpath(root);
  const target = await realTarget(path.resolve(realRoot, requested || '.'));
  if (!isInside(realRoot, target)) {
    throw new Error(`Caminho fora do projeto: ${requested}`);
  }
  return target;
}

async function readablePath(
  ctx: OllamaToolContext,
  requested: string,
): Promise<string> {
  const absolute = path.resolve(ctx.root, requested);
  if (ctx.readablePaths.some((item) => path.resolve(item) === absolute)) {
    return absolute;
  }
  return resolveProjectPath(ctx.root, requested);
}

async function writablePath(
  ctx: OllamaToolContext,
  requested: string,
): Promise<string> {
  const target = await resolveProjectPath(ctx.root, requested);
  const segments = path.relative(await realpath(ctx.root), target).split(path.sep);
  if (segments.includes('.git')) {
    throw new Error('A pasta .git não pode ser alterada.');
  }
  return target;
}

async function walk(
  dir: string,
  files: string[],
  signal: AbortSignal,
): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (signal.aborted || files.length >= 5_000) return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) await walk(full, files, signal);
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
}

async function filesUnder(
  ctx: OllamaToolContext,
  requested: string,
): Promise<{ root: string; files: string[] }> {
  const root = await realpath(ctx.root);
  const start = await resolveProjectPath(ctx.root, requested);
  if ((await stat(start)).isFile()) return { root, files: [start] };
  const files: string[] = [];
  await walk(start, files, ctx.signal);
  return { root, files };
}

function relativeName(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function clip(text: string, max: number): string {
  return text.length <= max
    ? text
    : `${text.slice(0, max)}\n[saída cortada: ${text.length - max} caracteres a mais]`;
}

function runCommand(command: string, ctx: OllamaToolContext): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: ctx.root,
      shell: true,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NO_COLOR: '1',
        GIT_TERMINAL_PROMPT: '0',
        GIT_EDITOR: 'true',
      },
    });
    let output = '';
    let settled = false;
    const collect = (chunk: Buffer) => {
      // Mantém o fim, onde costumam estar os erros.
      output = (output + chunk.toString('utf8')).slice(-ctx.maxOutputChars);
    };
    const finish = (status: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ctx.signal.removeEventListener('abort', abort);
      resolve(`${status}\n${output}`.trim());
    };
    const stop = (status: string) => {
      killProcessTree(child.pid, 'SIGKILL');
      finish(status);
    };
    const abort = () => stop('Comando cancelado.');
    const timer = setTimeout(
      () => stop('Tempo limite de 2 minutos excedido.'),
      COMMAND_TIMEOUT_MS,
    );
    ctx.signal.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error) => finish(`Falha: ${error.message}`));
    child.on('close', (code) => finish(`Código de saída: ${code}`));
  });
}

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string') {
    throw new Error(`Argumento obrigatório ausente: ${key}`);
  }
  return value;
}

async function dispatch(
  name: string,
  args: Record<string, unknown>,
  ctx: OllamaToolContext,
): Promise<string> {
  const requested = typeof args.path === 'string' ? args.path : '.';
  switch (name) {
    case 'list_files': {
      const { root, files } = await filesUnder(ctx, requested);
      const names = files.slice(0, MAX_LIST_ENTRIES).map((f) => relativeName(root, f));
      if (files.length > MAX_LIST_ENTRIES) {
        names.push(`[mais ${files.length - MAX_LIST_ENTRIES} arquivos; liste uma subpasta]`);
      }
      return names.join('\n') || 'Pasta vazia.';
    }
    case 'read_file': {
      const file = await readablePath(ctx, stringArg(args, 'path'));
      const lines = (await readFile(file, 'utf8')).split('\n');
      const offset = Math.max(1, Math.floor(Number(args.offset) || 1));
      const limit = Math.max(1, Math.floor(Number(args.limit) || lines.length));
      return lines.slice(offset - 1, offset - 1 + limit).join('\n');
    }
    case 'search': {
      const pattern = new RegExp(stringArg(args, 'pattern'));
      const { root, files } = await filesUnder(ctx, requested);
      const matches: string[] = [];
      for (const file of files) {
        if (ctx.signal.aborted || matches.length >= MAX_SEARCH_MATCHES) break;
        if ((await stat(file)).size > MAX_SEARCH_FILE_BYTES) continue;
        const text = await readFile(file, 'utf8');
        if (text.includes('\0')) continue;
        text.split('\n').forEach((line, index) => {
          if (matches.length < MAX_SEARCH_MATCHES && pattern.test(line)) {
            matches.push(`${relativeName(root, file)}:${index + 1}: ${line.trim().slice(0, 200)}`);
          }
        });
      }
      return matches.join('\n') || 'Nenhuma ocorrência.';
    }
    case 'write_file': {
      const file = await writablePath(ctx, stringArg(args, 'path'));
      const content = stringArg(args, 'content');
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content, 'utf8');
      return 'Arquivo gravado.';
    }
    case 'edit_file': {
      const file = await writablePath(ctx, stringArg(args, 'path'));
      const original = await readFile(file, 'utf8');
      // O modelo escreve "\n"; arquivos no Windows costumam usar "\r\n".
      const eol = original.includes('\r\n') ? '\r\n' : '\n';
      const toEol = (text: string) => text.replace(/\r?\n/g, eol);
      const oldText = toEol(stringArg(args, 'old_text'));
      const newText = toEol(stringArg(args, 'new_text'));
      const parts = oldText ? original.split(oldText) : [];
      if (parts.length !== 2) {
        throw new Error(
          parts.length > 2
            ? 'old_text aparece mais de uma vez; inclua mais contexto.'
            : 'old_text não encontrado; leia o arquivo e copie o trecho exato.',
        );
      }
      await writeFile(file, parts.join(newText), 'utf8');
      return 'Arquivo editado.';
    }
    case 'run_command': {
      if (!ctx.allowCommands) throw new Error('Comandos estão desativados.');
      const command = stringArg(args, 'command');
      const blocked = blockedCommandReason(command, ctx.allowCommit);
      if (blocked) throw new Error(blocked);
      return runCommand(command, ctx);
    }
    default:
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
}

/** Erros voltam como texto para o modelo poder se corrigir. */
export async function runOllamaTool(
  name: string,
  args: Record<string, unknown>,
  ctx: OllamaToolContext,
): Promise<string> {
  try {
    return clip(await dispatch(name, args, ctx), ctx.maxOutputChars);
  } catch (error) {
    return `Erro: ${error instanceof Error ? error.message : String(error)}`;
  }
}
