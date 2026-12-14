import { execFile } from 'node:child_process';
import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { isGitRepo } from './git-undo.js';

const execFileAsync = promisify(execFile);

const CONFLICT_XY = /^(?:UU|AA|DD|AU|UA|DU|UD)$/;

export type ConflictOpKind = 'merge' | 'rebase' | 'cherry-pick' | 'none';

export type ConflictFileInfo = {
  path: string;
  xy: string;
};

export type ConflictTextSegment = {
  kind: 'text';
  text: string;
};

export type ConflictHunkSegment = {
  kind: 'conflict';
  id: number;
  oursLabel: string;
  theirsLabel: string;
  ours: string;
  theirs: string;
};

export type ConflictSegment = ConflictTextSegment | ConflictHunkSegment;

export type ConflictFileView = {
  path: string;
  xy: string;
  binary: boolean;
  hasMarkers: boolean;
  segments: ConflictSegment[];
  raw: string | null;
};

export type ConflictBlockChoice = 'ours' | 'theirs' | 'both';

export type ConflictStatus = {
  kind: ConflictOpKind;
  files: ConflictFileInfo[];
  inProgress: boolean;
};

async function git(
  cwd: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      {
        cwd,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 120_000,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_PAGER: 'cat',
          PAGER: 'cat',
        },
      },
    );
    return {
      code: 0,
      stdout: String(stdout ?? '').trimEnd(),
      stderr: String(stderr ?? '').trimEnd(),
    };
  } catch (error) {
    const err = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    return {
      code: typeof err.code === 'number' ? err.code : 1,
      stdout: String(err.stdout ?? '').trimEnd(),
      stderr: String(err.stderr ?? err.message ?? '').trimEnd(),
    };
  }
}

async function gitPathExists(cwd: string, rel: string): Promise<boolean> {
  const result = await git(cwd, ['rev-parse', '--git-path', rel]);
  if (result.code !== 0) return false;
  const abs = path.resolve(cwd, result.stdout.trim());
  try {
    await access(abs);
    return true;
  } catch {
    return false;
  }
}

export async function detectConflictOpKind(
  cwd: string,
): Promise<ConflictOpKind> {
  if (await gitPathExists(cwd, 'REBASE_HEAD')) return 'rebase';
  if (await gitPathExists(cwd, 'CHERRY_PICK_HEAD')) return 'cherry-pick';
  if (await gitPathExists(cwd, 'MERGE_HEAD')) return 'merge';
  return 'none';
}

/**
 * Resolve path relativo ao repo; rejeita traversal.
 */
export function safeRepoRelativePath(
  cwd: string,
  filePath: string,
): string | null {
  const trimmed = filePath.replace(/\\/g, '/').trim();
  if (!trimmed || trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) {
    return null;
  }
  if (trimmed.split('/').some((part) => part === '..')) return null;
  const abs = path.resolve(cwd, trimmed);
  const root = path.resolve(cwd);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return path.relative(root, abs).replace(/\\/g, '/');
}

export function parseConflictMarkers(content: string): {
  segments: ConflictSegment[];
  conflictCount: number;
} {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const segments: ConflictSegment[] = [];
  let buffer: string[] = [];
  let conflictId = 0;
  let i = 0;

  const flushText = () => {
    if (buffer.length === 0) return;
    segments.push({ kind: 'text', text: buffer.join('\n') });
    buffer = [];
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const start = /^<<<<<<<(?:\s+(.*))?$/.exec(line);
    if (!start) {
      buffer.push(line);
      i += 1;
      continue;
    }

    flushText();
    const oursLabel = (start[1] || 'HEAD').trim() || 'HEAD';
    i += 1;
    const oursLines: string[] = [];
    while (i < lines.length && !/^=======\s*$/.test(lines[i]!)) {
      oursLines.push(lines[i]!);
      i += 1;
    }
    if (i >= lines.length) {
      // Marcador quebrado: devolve como texto.
      segments.push({
        kind: 'text',
        text: [`<<<<<<< ${oursLabel}`, ...oursLines].join('\n'),
      });
      break;
    }
    i += 1; // =======
    const theirsLines: string[] = [];
    let theirsLabel = 'theirs';
    while (i < lines.length) {
      const end = /^>>>>>>>(?:\s+(.*))?$/.exec(lines[i]!);
      if (end) {
        theirsLabel = (end[1] || 'theirs').trim() || 'theirs';
        i += 1;
        break;
      }
      theirsLines.push(lines[i]!);
      i += 1;
    }

    conflictId += 1;
    segments.push({
      kind: 'conflict',
      id: conflictId,
      oursLabel,
      theirsLabel,
      ours: oursLines.join('\n'),
      theirs: theirsLines.join('\n'),
    });
  }

  flushText();
  return { segments, conflictCount: conflictId };
}

export function applyConflictChoices(
  segments: ConflictSegment[],
  choices: Record<string, ConflictBlockChoice>,
): string {
  const parts: string[] = [];
  for (const segment of segments) {
    if (segment.kind === 'text') {
      parts.push(segment.text);
      continue;
    }
    const choice = choices[String(segment.id)] || choices[segment.id];
    if (choice === 'theirs') {
      parts.push(segment.theirs);
    } else if (choice === 'both') {
      const joined = [segment.ours, segment.theirs]
        .filter((part) => part.length > 0)
        .join('\n');
      parts.push(joined);
    } else {
      // default ours
      parts.push(segment.ours);
    }
  }
  return parts.join('\n');
}

export async function getConflictStatus(
  cwd: string,
): Promise<ConflictStatus> {
  if (!(await isGitRepo(cwd))) {
    return { kind: 'none', files: [], inProgress: false };
  }

  const kind = await detectConflictOpKind(cwd);
  const status = await git(cwd, ['status', '--porcelain']);
  const files: ConflictFileInfo[] = [];
  if (status.code === 0) {
    for (const raw of status.stdout.split(/\r?\n/)) {
      if (raw.length < 4) continue;
      const xy = raw.slice(0, 2);
      if (!CONFLICT_XY.test(xy)) continue;
      let filePath = raw.slice(3).trim();
      if (filePath.includes(' -> ')) {
        filePath = filePath.split(' -> ').pop()?.trim() || filePath;
      }
      if (filePath.startsWith('"') && filePath.endsWith('"')) {
        filePath = filePath.slice(1, -1).replace(/\\(["\\])/g, '$1');
      }
      files.push({ path: filePath.replace(/\\/g, '/'), xy });
    }
  }

  return {
    kind,
    files,
    inProgress: kind !== 'none' || files.length > 0,
  };
}

export async function readConflictFile(
  cwd: string,
  filePath: string,
): Promise<ConflictFileView> {
  const rel = safeRepoRelativePath(cwd, filePath);
  if (!rel) {
    throw new Error('Caminho de arquivo inválido.');
  }

  const status = await getConflictStatus(cwd);
  const meta = status.files.find((item) => item.path === rel) || {
    path: rel,
    xy: 'UU',
  };

  const abs = path.join(cwd, rel);
  let raw: string;
  try {
    const buf = await readFile(abs);
    if (buf.includes(0)) {
      return {
        path: rel,
        xy: meta.xy,
        binary: true,
        hasMarkers: false,
        segments: [],
        raw: null,
      };
    }
    raw = buf.toString('utf8');
  } catch {
    return {
      path: rel,
      xy: meta.xy,
      binary: false,
      hasMarkers: false,
      segments: [],
      raw: null,
    };
  }

  const parsed = parseConflictMarkers(raw);
  return {
    path: rel,
    xy: meta.xy,
    binary: false,
    hasMarkers: parsed.conflictCount > 0,
    segments: parsed.segments,
    raw,
  };
}

export async function resolveConflictFile(
  cwd: string,
  filePath: string,
  body: {
    choice?: 'ours' | 'theirs';
    blockChoices?: Record<string, ConflictBlockChoice>;
    content?: string;
  },
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const rel = safeRepoRelativePath(cwd, filePath);
  if (!rel) return { ok: false, error: 'Caminho de arquivo inválido.' };

  if (body.choice === 'ours' || body.choice === 'theirs') {
    const co = await git(cwd, [
      'checkout',
      body.choice === 'ours' ? '--ours' : '--theirs',
      '--',
      rel,
    ]);
    if (co.code !== 0) {
      return {
        ok: false,
        error: co.stderr || co.stdout || `Falha em checkout --${body.choice}`,
      };
    }
  } else if (typeof body.content === 'string') {
    const abs = path.join(cwd, rel);
    await writeFile(abs, body.content, 'utf8');
  } else if (body.blockChoices) {
    const view = await readConflictFile(cwd, rel);
    if (view.binary) {
      return { ok: false, error: 'Arquivo binário: use ours/theirs no arquivo todo.' };
    }
    if (!view.hasMarkers || view.segments.length === 0) {
      return {
        ok: false,
        error: 'Arquivo sem marcadores de conflito para aplicar escolhas.',
      };
    }
    const next = applyConflictChoices(view.segments, body.blockChoices);
    await writeFile(path.join(cwd, rel), next, 'utf8');
  } else {
    return {
      ok: false,
      error: 'Informe choice (ours|theirs), blockChoices ou content.',
    };
  }

  const add = await git(cwd, ['add', '--', rel]);
  if (add.code !== 0) {
    return {
      ok: false,
      error: add.stderr || add.stdout || 'Falha em git add após resolver.',
    };
  }
  return { ok: true, path: rel };
}

export async function continueAfterConflicts(
  cwd: string,
): Promise<{ ok: boolean; summary: string }> {
  const status = await getConflictStatus(cwd);
  if (status.files.length > 0) {
    return {
      ok: false,
      summary: `Ainda há ${status.files.length} arquivo(s) em conflito. Resolva todos antes de continuar.`,
    };
  }

  const kind = status.kind !== 'none' ? status.kind : await detectConflictOpKind(cwd);
  if (kind === 'rebase') {
    const result = await git(cwd, ['-c', 'core.editor=true', 'rebase', '--continue']);
    return {
      ok: result.code === 0,
      summary:
        result.code === 0
          ? 'Rebase continuado.'
          : result.stderr || result.stdout || 'Falha em rebase --continue',
    };
  }
  if (kind === 'cherry-pick') {
    const result = await git(cwd, [
      '-c',
      'core.editor=true',
      'cherry-pick',
      '--continue',
    ]);
    return {
      ok: result.code === 0,
      summary:
        result.code === 0
          ? 'Cherry-pick continuado.'
          : result.stderr || result.stdout || 'Falha em cherry-pick --continue',
    };
  }
  if (kind === 'merge') {
    const result = await git(cwd, [
      '-c',
      'core.editor=true',
      'commit',
      '--no-edit',
      '--no-verify',
    ]);
    return {
      ok: result.code === 0,
      summary:
        result.code === 0
          ? 'Merge concluído.'
          : result.stderr || result.stdout || 'Falha ao concluir merge',
    };
  }

  return {
    ok: true,
    summary: 'Nenhuma operação de merge/rebase em andamento.',
  };
}

export async function abortConflicts(
  cwd: string,
): Promise<{ ok: boolean; summary: string }> {
  const kind = await detectConflictOpKind(cwd);
  if (kind === 'rebase') {
    const result = await git(cwd, ['rebase', '--abort']);
    return {
      ok: result.code === 0,
      summary:
        result.code === 0
          ? 'Rebase abortado.'
          : result.stderr || result.stdout || 'Falha em rebase --abort',
    };
  }
  if (kind === 'cherry-pick') {
    const result = await git(cwd, ['cherry-pick', '--abort']);
    return {
      ok: result.code === 0,
      summary:
        result.code === 0
          ? 'Cherry-pick abortado.'
          : result.stderr || result.stdout || 'Falha em cherry-pick --abort',
    };
  }
  if (kind === 'merge') {
    const result = await git(cwd, ['merge', '--abort']);
    return {
      ok: result.code === 0,
      summary:
        result.code === 0
          ? 'Merge abortado.'
          : result.stderr || result.stdout || 'Falha em merge --abort',
    };
  }
  return { ok: false, summary: 'Nada para abortar.' };
}
