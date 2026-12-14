import { access } from 'node:fs/promises';
import path from 'node:path';
import type { AgentProgress } from './agent-progress.js';
import type { AgentRunResult } from './backend.js';
import { silentExecFile, silentExecSpawnable } from './backends/silent-exec.js';
import {
  preferWindowsExecutable,
  toSpawnableCli,
} from './backends/spawnable-cli.js';

export type DirectPkgPlan = {
  bin: string;
  args: string[];
  label: string;
};

const INSTALL_INTENT_RE =
  /\b(install|instala(?:r)?|instale|adiciona(?:r)?|adicione|add|i\b|require|pegar|baixa(?:r)?)\b/i;

/** Solicitação claro de instalar deps do projeto (sem nome de pacote). */
const INSTALL_ALL_RE =
  /\b(install|instala(?:r)?|instale|baixa(?:r)?)\b/i;

/** Edição de .env / variável / arquivo — não é install de pacote. */
const FILE_OR_ENV_EDIT_RE =
  /\b(\.env(?:\.\w+)?|env\.example|\.env\.example|vari[aá]ve(?:l|is)|arquivo|ficheiro|worktree)\b/i;

/** Tokens perigosos — nunca passam para o spawn. */
const UNSAFE_TOKEN_RE =
  /[;&|`$<>]|^\s*$|\n|\r|\$\(|`|\|\||&&/;

type ManagerSpec = {
  bin: string;
  /** Primeiro token após o bin (ex.: install, add). */
  allowSubs: Set<string>;
  /** Para `dotnet add package`, segundo nível. */
  allowNested?: Record<string, Set<string>>;
};

const MANAGERS: ManagerSpec[] = [
  {
    bin: 'npm',
    allowSubs: new Set([
      'install',
      'i',
      'add',
      'ci',
      'uninstall',
      'remove',
      'rm',
      'un',
      'update',
      'upgrade',
    ]),
  },
  {
    bin: 'yarn',
    allowSubs: new Set([
      'add',
      'install',
      'remove',
      'upgrade',
      'up',
    ]),
  },
  {
    bin: 'pnpm',
    allowSubs: new Set([
      'add',
      'install',
      'i',
      'remove',
      'rm',
      'update',
      'up',
    ]),
  },
  {
    bin: 'bun',
    allowSubs: new Set([
      'add',
      'install',
      'i',
      'remove',
      'rm',
      'update',
    ]),
  },
  {
    bin: 'pip',
    allowSubs: new Set(['install', 'uninstall', 'download']),
  },
  {
    bin: 'pip3',
    allowSubs: new Set(['install', 'uninstall', 'download']),
  },
  {
    bin: 'poetry',
    allowSubs: new Set(['add', 'install', 'remove', 'update']),
  },
  {
    bin: 'uv',
    allowSubs: new Set(['add', 'remove', 'sync', 'pip']),
    allowNested: {
      pip: new Set(['install', 'uninstall', 'download']),
    },
  },
  {
    bin: 'pipenv',
    allowSubs: new Set(['install', 'uninstall', 'update']),
  },
  {
    bin: 'cargo',
    allowSubs: new Set(['add', 'install', 'remove']),
  },
  {
    bin: 'go',
    allowSubs: new Set(['get', 'install']),
    allowNested: {
      mod: new Set(['tidy', 'download', 'vendor']),
    },
  },
  {
    bin: 'gem',
    allowSubs: new Set(['install', 'uninstall', 'update']),
  },
  {
    bin: 'bundle',
    allowSubs: new Set(['install', 'add', 'update', 'remove']),
  },
  {
    bin: 'composer',
    allowSubs: new Set([
      'require',
      'install',
      'update',
      'remove',
    ]),
  },
  {
    bin: 'dotnet',
    allowSubs: new Set(['add', 'remove', 'restore']),
    allowNested: {
      add: new Set(['package']),
      remove: new Set(['package']),
    },
  },
  {
    bin: 'mix',
    allowSubs: new Set(['deps.get', 'deps.update', 'local.hex', 'local.rebar']),
  },
  {
    bin: 'flutter',
    allowSubs: new Set(['pub']),
    allowNested: {
      pub: new Set(['get', 'add', 'remove', 'upgrade']),
    },
  },
  {
    bin: 'dart',
    allowSubs: new Set(['pub']),
    allowNested: {
      pub: new Set(['get', 'add', 'remove', 'upgrade']),
    },
  },
  {
    bin: 'deno',
    allowSubs: new Set(['add', 'install']),
  },
  {
    bin: 'maven',
    allowSubs: new Set(['dependency:resolve', 'dependency:get']),
  },
  {
    bin: 'mvn',
    allowSubs: new Set(['dependency:resolve', 'dependency:get']),
  },
  {
    bin: 'gradle',
    allowSubs: new Set(['dependencies']),
  },
];

const BIN_SET = new Set(MANAGERS.map((m) => m.bin));

/** Runtimes/CLIs: só --version / -v / --help (sem install). */
const VERSION_ONLY_BINS = new Set([
  'node',
  'nodejs',
  'python',
  'python3',
  'rustc',
  'java',
  'javac',
  'ruby',
  'php',
  'dotnet',
  'deno',
  'bun',
]);

const INFO_ARGS = new Set([
  '--version',
  '-v',
  '-V',
  'version',
  '--help',
  '-h',
  'help',
]);

/**
 * Solicitações claros de instalação/remoção de libs (e --version) — mesa sem LLM.
 */
export function resolveDirectPkgPlan(
  intent: string | null | undefined,
  utterance: string,
  localPath?: string | null,
): DirectPkgPlan | null {
  if (process.env.AGENT_DIRECT_PKG === '0') return null;

  const text = utterance.trim();
  if (!text) return null;

  // Recusa linha com metacaracteres de shell (injection).
  if (/[;&|`$<>]|\|\||&&|\$\(/.test(text)) return null;

  const fromLine = tryParsePkgCommandLine(text);
  if (fromLine) return fromLine;

  // NL com gestor explícito no texto ("instala X com npm").
  return resolvePkgFromPhrase(text, intent);
}

function tryParsePkgCommandLine(text: string): DirectPkgPlan | null {
  const tokens = tokenize(text);
  if (tokens.length === 0) return null;

  // "npx ..." não é install de dep no projeto — deixa o agente.
  if (tokens[0]?.toLowerCase() === 'npx') return null;

  const bin = tokens[0]?.toLowerCase();
  if (!bin) return null;

  const args = tokens.slice(1);
  if (args.some((t) => UNSAFE_TOKEN_RE.test(t))) return null;

  // npm --version / node -v / python --version
  if (isSafeInfoArgs(args)) {
    if (BIN_SET.has(bin) || VERSION_ONLY_BINS.has(bin)) {
      return {
        bin,
        args,
        label: [bin, ...args].join(' '),
      };
    }
  }

  if (!BIN_SET.has(bin)) return null;

  const spec = MANAGERS.find((m) => m.bin === bin);
  if (!spec) return null;

  if (!isAllowedArgv(spec, args)) return null;

  return {
    bin: spec.bin,
    args,
    label: [spec.bin, ...args].join(' '),
  };
}

function isSafeInfoArgs(args: string[]): boolean {
  if (args.length === 0) return false;
  return args.every((a) => INFO_ARGS.has(a));
}

function isAllowedArgv(spec: ManagerSpec, args: string[]): boolean {
  if (isSafeInfoArgs(args)) return true;

  if (args.length === 0) {
    // `npm install` / `yarn` / `composer install` sem args = ok se install implícito
    return spec.bin === 'yarn' || false;
  }

  const sub = args[0];
  if (INFO_ARGS.has(sub) && args.every((a) => INFO_ARGS.has(a))) {
    return true;
  }
  // go mod tidy
  if (spec.bin === 'go' && sub === 'mod' && args[1]) {
    return Boolean(spec.allowNested?.mod?.has(args[1]));
  }
  // uv pip install …
  if (spec.bin === 'uv' && sub === 'pip' && args[1]) {
    return Boolean(spec.allowNested?.pip?.has(args[1]));
  }
  // flutter pub add …
  if (
    (spec.bin === 'flutter' || spec.bin === 'dart') &&
    sub === 'pub' &&
    args[1]
  ) {
    return Boolean(spec.allowNested?.pub?.has(args[1]));
  }
  // dotnet add package X
  if (spec.bin === 'dotnet' && sub === 'add') {
    return args[1] === 'package';
  }
  if (spec.bin === 'dotnet' && sub === 'remove') {
    return args[1] === 'package';
  }
  if (spec.bin === 'dotnet' && sub === 'restore') {
    return true;
  }

  // mix deps.get (single token with dot)
  if (spec.allowSubs.has(sub)) return true;

  return false;
}

function looksLikeFileOrEnvEdit(text: string): boolean {
  return FILE_OR_ENV_EDIT_RE.test(text);
}

/** "adicione lodash" precisa de pacote; install-all só com verbo de instalar. */
function allowsBareInstallAll(text: string): boolean {
  return INSTALL_ALL_RE.test(text);
}

function looksLikeEnvVarOrAssignment(token: string): boolean {
  if (/=/.test(token)) return true;
  // EXAMPLE_TEST, API_KEY — nome de env, não pacote npm
  return /^[A-Z][A-Z0-9_]*$/.test(token) && token.includes('_');
}

function resolvePkgFromPhrase(
  text: string,
  intent: string | null | undefined,
): DirectPkgPlan | null {
  const lower = text.toLowerCase();

  if (!INSTALL_INTENT_RE.test(text) && intent !== 'install') {
    return null;
  }

  // "adicione variável no .env" / "arquivo env.example" — não é pacote
  if (looksLikeFileOrEnvEdit(text)) return null;

  // Evita capturar "implementa instalação de feature X"
  if (
    /\b(feature|tela|página|pagina|componente|endpoint|função|funcao|botão|botao)\b/i.test(
      text,
    ) &&
    !/\b(npm|yarn|pnpm|bun|pip|poetry|cargo|composer|gem|bundle|dotnet|uv|go\s+get)\b/i.test(
      text,
    )
  ) {
    return null;
  }

  const pkg = extractPackageName(text);
  const manager = detectManagerInText(lower);
  if (manager && pkg) return planForManagerAdd(manager, pkg);
  // "instala as deps com npm" — ok; "adicione X" sem pacote — não
  if (manager && !pkg && allowsBareInstallAll(text)) {
    return planForManagerInstallAll(manager);
  }
  return null;
}

/**
 * Resolve NL com inferência de gestor a partir do projeto (package.json, etc.).
 */
export async function resolveDirectPkgPlanAsync(
  intent: string | null | undefined,
  utterance: string,
  localPath: string | null | undefined,
): Promise<DirectPkgPlan | null> {
  const sync = resolveDirectPkgPlan(intent, utterance, localPath);
  if (sync) return sync;

  if (process.env.AGENT_DIRECT_PKG === '0') return null;
  const text = utterance.trim();
  if (!text) return null;
  if (/[;&|`$<>]|\|\||&&|\$\(/.test(text)) return null;
  if (!INSTALL_INTENT_RE.test(text) && intent !== 'install') return null;
  if (looksLikeFileOrEnvEdit(text)) return null;
  if (
    /\b(feature|tela|página|pagina|componente|endpoint|função|funcao|botão|botao)\b/i.test(
      text,
    )
  ) {
    return null;
  }

  const pkg = extractPackageName(text);
  const manager =
    detectManagerInText(text.toLowerCase()) ||
    (localPath ? await inferManagerFromProject(localPath) : null);
  if (!manager) return null;

  if (pkg) return planForManagerAdd(manager, pkg);
  // Sem pacote: só install-all se o verbo for instalar (não "adicione…")
  if (!allowsBareInstallAll(text)) return null;
  return planForManagerInstallAll(manager);
}

function planForManagerAdd(manager: string, pkg: string): DirectPkgPlan | null {
  if (UNSAFE_TOKEN_RE.test(pkg) || pkg.length > 180) return null;
  switch (manager) {
    case 'npm':
      return { bin: 'npm', args: ['install', pkg], label: `npm install ${pkg}` };
    case 'yarn':
      return { bin: 'yarn', args: ['add', pkg], label: `yarn add ${pkg}` };
    case 'pnpm':
      return { bin: 'pnpm', args: ['add', pkg], label: `pnpm add ${pkg}` };
    case 'bun':
      return { bin: 'bun', args: ['add', pkg], label: `bun add ${pkg}` };
    case 'pip':
    case 'pip3':
      return {
        bin: manager,
        args: ['install', pkg],
        label: `${manager} install ${pkg}`,
      };
    case 'poetry':
      return { bin: 'poetry', args: ['add', pkg], label: `poetry add ${pkg}` };
    case 'uv':
      return { bin: 'uv', args: ['add', pkg], label: `uv add ${pkg}` };
    case 'cargo':
      return { bin: 'cargo', args: ['add', pkg], label: `cargo add ${pkg}` };
    case 'go':
      return { bin: 'go', args: ['get', pkg], label: `go get ${pkg}` };
    case 'gem':
      return { bin: 'gem', args: ['install', pkg], label: `gem install ${pkg}` };
    case 'composer':
      return {
        bin: 'composer',
        args: ['require', pkg],
        label: `composer require ${pkg}`,
      };
    case 'dotnet':
      return {
        bin: 'dotnet',
        args: ['add', 'package', pkg],
        label: `dotnet add package ${pkg}`,
      };
    case 'deno':
      return { bin: 'deno', args: ['add', pkg], label: `deno add ${pkg}` };
    default:
      return null;
  }
}

function planForManagerInstallAll(manager: string): DirectPkgPlan | null {
  switch (manager) {
    case 'npm':
      return { bin: 'npm', args: ['install'], label: 'npm install' };
    case 'yarn':
      return { bin: 'yarn', args: ['install'], label: 'yarn install' };
    case 'pnpm':
      return { bin: 'pnpm', args: ['install'], label: 'pnpm install' };
    case 'bun':
      return { bin: 'bun', args: ['install'], label: 'bun install' };
    case 'poetry':
      return { bin: 'poetry', args: ['install'], label: 'poetry install' };
    case 'uv':
      return { bin: 'uv', args: ['sync'], label: 'uv sync' };
    case 'pipenv':
      return { bin: 'pipenv', args: ['install'], label: 'pipenv install' };
    case 'composer':
      return { bin: 'composer', args: ['install'], label: 'composer install' };
    case 'bundle':
      return { bin: 'bundle', args: ['install'], label: 'bundle install' };
    case 'dotnet':
      return { bin: 'dotnet', args: ['restore'], label: 'dotnet restore' };
    case 'flutter':
      return { bin: 'flutter', args: ['pub', 'get'], label: 'flutter pub get' };
    case 'dart':
      return { bin: 'dart', args: ['pub', 'get'], label: 'dart pub get' };
    case 'mix':
      return { bin: 'mix', args: ['deps.get'], label: 'mix deps.get' };
    case 'go':
      return { bin: 'go', args: ['mod', 'download'], label: 'go mod download' };
    default:
      return null;
  }
}

function detectManagerInText(lower: string): string | null {
  const order = [
    'pnpm',
    'yarn',
    'bun',
    'npm',
    'poetry',
    'pipenv',
    'pip3',
    'pip',
    'uv',
    'cargo',
    'composer',
    'bundle',
    'gem',
    'dotnet',
    'flutter',
    'deno',
    'go',
    'mix',
  ];
  for (const bin of order) {
    if (new RegExp(`\\b${bin}\\b`, 'i').test(lower)) return bin;
  }
  return null;
}

function extractPackageName(text: string): string | null {
  // "npm install lodash", "instala axios", "adiciona @scope/pkg", "pip install requests==2"
  const patterns = [
    /\b(?:npm|yarn|pnpm|bun|pip3?|poetry|uv|cargo|gem|composer|deno)\s+(?:install|i|add|require|get)\s+([@\w./:~^=<>+-]+)/i,
    /\b(?:dotnet)\s+add\s+package\s+([\w.]+)/i,
    /\b(?:go)\s+get\s+([@\w./:~+-]+)/i,
    /\b(?:instala(?:r)?|instale|adiciona(?:r)?|adicione|add|install)\s+(?:a\s+(?:lib|biblioteca|pacote|package|dependência|dependencia)\s+)?([@\w./:~^=<>+-]+)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    const raw = m?.[1]?.trim();
    if (!raw) continue;
    if (
      /^(a|o|as|os|um|uma|lib|biblioteca|pacote|package|dependência|dependencia|dependências|dependencias|deps|dependencies|no|na|do|da|de|em|com|para|por|projeto|variavel|variável|example|exemplo|algo|isso|aquilo)$/i.test(
        raw,
      )
    ) {
      continue;
    }
    if (looksLikeEnvVarOrAssignment(raw)) continue;
    if (UNSAFE_TOKEN_RE.test(raw)) continue;
    return raw;
  }
  return null;
}

async function inferManagerFromProject(
  localPath: string,
): Promise<string | null> {
  const checks: Array<[string, string]> = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
    ['package-lock.json', 'npm'],
    ['package.json', 'npm'],
    ['poetry.lock', 'poetry'],
    ['pyproject.toml', 'poetry'],
    ['Pipfile', 'pipenv'],
    ['requirements.txt', 'pip'],
    ['Cargo.toml', 'cargo'],
    ['go.mod', 'go'],
    ['composer.json', 'composer'],
    ['Gemfile', 'bundle'],
    ['pubspec.yaml', 'flutter'],
    ['mix.exs', 'mix'],
    ['deno.json', 'deno'],
    ['deno.jsonc', 'deno'],
  ];
  for (const [file, manager] of checks) {
    try {
      await access(path.join(localPath, file));
      // pyproject sem poetry.lock → preferir uv/poetry/pip; tenta poetry se [tool.poetry] — simplifica: poetry
      if (file === 'pyproject.toml') {
        // se só pyproject, uv é comum; poetry também. Preferir uv se existir uv.lock
        try {
          await access(path.join(localPath, 'uv.lock'));
          return 'uv';
        } catch {
          return 'poetry';
        }
      }
      return manager;
    } catch {
      // next
    }
  }
  // .csproj no diretório
  try {
    const { readdir } = await import('node:fs/promises');
    const entries = await readdir(localPath);
    if (entries.some((e) => e.endsWith('.csproj') || e.endsWith('.sln'))) {
      return 'dotnet';
    }
  } catch {
    // ignore
  }
  return null;
}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

async function resolveBin(bin: string): Promise<string | null> {
  if (process.platform === 'win32') {
    const where = await silentExecFile('where.exe', [bin], {
      timeoutMs: 8_000,
    });
    const paths = where.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return preferWindowsExecutable(paths);
  }
  const which = await silentExecFile('which', [bin], { timeoutMs: 8_000 });
  const line = which.stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return line || null;
}

async function report(
  onProgress: ((p: AgentProgress) => void | Promise<void>) | undefined,
  phase: string,
  detail: string | null,
  eventCount: { n: number },
): Promise<void> {
  eventCount.n += 1;
  await onProgress?.({
    phase,
    detail,
    toolName: 'pkg',
    lastEventAt: new Date().toISOString(),
    eventCount: eventCount.n,
  });
}

export async function runDirectPkg(input: {
  localPath: string;
  plan: DirectPkgPlan;
  onProgress?: (progress: AgentProgress) => void | Promise<void>;
}): Promise<AgentRunResult> {
  const events = { n: 0 };
  await report(
    input.onProgress,
    'Instalação local (sem agente)…',
    input.plan.label,
    events,
  );

  const resolved = await resolveBin(input.plan.bin);
  if (!resolved) {
    return {
      ok: false,
      summary: `Comando "${input.plan.bin}" não encontrado no PATH. Instale o gestor e tente de novo.`,
    };
  }

  const spawnable = toSpawnableCli(resolved, input.plan.args);
  await report(input.onProgress, input.plan.label, input.localPath, events);

  const result = await silentExecSpawnable(spawnable, {
    cwd: input.localPath,
    timeoutMs: 10 * 60_000,
    maxBuffer: 8_000_000,
    env: {
      CI: '1',
      npm_config_yes: 'true',
      NPM_CONFIG_FUND: 'false',
      NPM_CONFIG_AUDIT: 'false',
    },
  });

  const out = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
  const lines = [`$ ${input.plan.label}`, out || '(sem saída)'];

  if (result.code !== 0) {
    return {
      ok: false,
      summary: [
        `Falha em ${input.plan.label} (código ${result.code ?? '?'})`,
        ...lines,
      ].join('\n\n'),
    };
  }

  await report(input.onProgress, 'Instalação concluída', null, events);
  return {
    ok: true,
    summary: [
      'Executado pela mesa (instalação direta, sem agente LLM).',
      ...lines,
    ].join('\n\n'),
  };
}
