import { access, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type ProjectMcpTransport = 'url' | 'command' | 'unknown';
export type ToolingScope = 'project' | 'user';

export type ProjectMcpInfo = {
  id: string;
  transport: ProjectMcpTransport;
  detail: string | null;
  source: string;
  scope: ToolingScope;
};

export type ProjectSkillInfo = {
  id: string;
  name: string;
  description: string | null;
  /** Caminho relativo/label para UI. */
  path: string;
  /** Caminho absoluto no disco (para carregar SKILL.md sob demanda). */
  absPath: string;
  scope: ToolingScope;
};

export type ProjectTooling = {
  projectPath: string;
  mcps: ProjectMcpInfo[];
  skills: ProjectSkillInfo[];
  sources: string[];
};

const PROJECT_MCP_FILES = ['.cursor/mcp.json', '.mcp.json'] as const;
const PROJECT_SKILL_ROOTS = [
  '.cursor/skills',
  '.agents/skills',
  'skills',
] as const;
const MAX_SKILL_DEPTH = 4;

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function hostFromUrl(raw: string): string | null {
  try {
    return new URL(raw).host || null;
  } catch {
    return null;
  }
}

function commandBase(command: unknown, args: unknown): string | null {
  if (typeof command !== 'string' || !command.trim()) return null;
  const base = command.trim();
  if (!Array.isArray(args) || args.length === 0) return base;
  const first = args.find((item) => typeof item === 'string' && item.trim());
  return first ? `${base} ${String(first)}` : base;
}

function parseMcpServers(
  raw: unknown,
  source: string,
  scope: ToolingScope,
): ProjectMcpInfo[] {
  if (!raw || typeof raw !== 'object') return [];
  const root = raw as Record<string, unknown>;
  const map =
    (root.mcpServers && typeof root.mcpServers === 'object'
      ? root.mcpServers
      : null) ||
    (root.servers && typeof root.servers === 'object' ? root.servers : null);
  if (!map || typeof map !== 'object') return [];

  const out: ProjectMcpInfo[] = [];
  for (const [id, value] of Object.entries(map as Record<string, unknown>)) {
    if (!id.trim()) continue;
    const entry =
      value && typeof value === 'object'
        ? (value as Record<string, unknown>)
        : {};
    const url = typeof entry.url === 'string' ? entry.url.trim() : '';
    const command = entry.command;
    const args = entry.args;
    let transport: ProjectMcpTransport = 'unknown';
    let detail: string | null = null;
    if (url) {
      transport = 'url';
      detail = hostFromUrl(url);
    } else if (typeof command === 'string' && command.trim()) {
      transport = 'command';
      detail = commandBase(command, args);
    }
    out.push({
      id: id.trim(),
      transport,
      detail,
      source,
      scope,
    });
  }
  return out;
}

function skillDescription(markdown: string): string | null {
  const text = markdown.replace(/^\uFEFF/, '');
  if (text.startsWith('---')) {
    const end = text.indexOf('\n---', 3);
    if (end !== -1) {
      const fm = text.slice(3, end);
      const desc = fm.match(
        /^(?:description|summary)\s*:\s*["']?(.+?)["']?\s*$/im,
      );
      if (desc?.[1]?.trim()) return desc[1].trim().slice(0, 160);
      const name = fm.match(/^name\s*:\s*["']?(.+?)["']?\s*$/im);
      if (name?.[1]?.trim()) return name[1].trim().slice(0, 160);
    }
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      return trimmed.replace(/^#+\s*/, '').trim().slice(0, 160) || null;
    }
    if (!trimmed.startsWith('---')) return trimmed.slice(0, 160);
  }
  return null;
}

async function walkSkillFiles(
  rootDir: string,
  relativeRoot: string,
  depth: number,
  out: Array<{ abs: string; rel: string }>,
): Promise<void> {
  if (depth > MAX_SKILL_DEPTH) return;
  let entries;
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.') continue;
    const abs = path.join(rootDir, entry.name);
    const rel = path.join(relativeRoot, entry.name).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      await walkSkillFiles(abs, rel, depth + 1, out);
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase() === 'skill.md') {
      out.push({ abs, rel });
    }
  }
}

type SkillRoot = {
  absRoot: string;
  label: string;
  scope: ToolingScope;
  pathPrefix: string;
};

function userHome(): string {
  return os.homedir();
}

function skillRootsFor(cwd: string): SkillRoot[] {
  const home = userHome();
  return [
    ...PROJECT_SKILL_ROOTS.map((root) => ({
      absRoot: path.join(cwd, root),
      label: root,
      scope: 'project' as const,
      pathPrefix: root,
    })),
    {
      absRoot: path.join(home, '.cursor', 'skills'),
      label: '~/.cursor/skills',
      scope: 'user',
      pathPrefix: '~/.cursor/skills',
    },
    {
      absRoot: path.join(home, '.agents', 'skills'),
      label: '~/.agents/skills',
      scope: 'user',
      pathPrefix: '~/.agents/skills',
    },
  ];
}

function mcpFilesFor(cwd: string): Array<{
  abs: string;
  label: string;
  scope: ToolingScope;
}> {
  const home = userHome();
  return [
    ...PROJECT_MCP_FILES.map((rel) => ({
      abs: path.join(cwd, rel),
      label: rel,
      scope: 'project' as const,
    })),
    {
      abs: path.join(home, '.cursor', 'mcp.json'),
      label: '~/.cursor/mcp.json',
      scope: 'user',
    },
  ];
}

async function listSkills(cwd: string): Promise<{
  skills: ProjectSkillInfo[];
  sources: string[];
}> {
  const skills: ProjectSkillInfo[] = [];
  const sources: string[] = [];
  const seen = new Set<string>();

  for (const root of skillRootsFor(cwd)) {
    if (!(await exists(root.absRoot))) continue;
    sources.push(root.label);
    const files: Array<{ abs: string; rel: string }> = [];
    await walkSkillFiles(root.absRoot, root.pathPrefix, 0, files);
    for (const file of files) {
      let markdown = '';
      try {
        markdown = await readFile(file.abs, 'utf8');
      } catch {
        continue;
      }
      const parent = path.basename(path.dirname(file.abs));
      const id = parent || file.rel;
      const key = id.toLowerCase();
      // projeto ganha de user se o mesmo id existir
      if (seen.has(key)) continue;
      seen.add(key);
      skills.push({
        id,
        name: parent,
        description: skillDescription(markdown),
        path: file.rel,
        absPath: file.abs,
        scope: root.scope,
      });
    }
  }

  skills.sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return { skills, sources };
}

async function listMcps(cwd: string): Promise<{
  mcps: ProjectMcpInfo[];
  sources: string[];
}> {
  const mcps: ProjectMcpInfo[] = [];
  const sources: string[] = [];
  const seen = new Set<string>();

  for (const file of mcpFilesFor(cwd)) {
    if (!(await exists(file.abs))) continue;
    sources.push(file.label);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(file.abs, 'utf8'));
    } catch {
      continue;
    }
    for (const item of parseMcpServers(parsed, file.label, file.scope)) {
      const key = item.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      mcps.push(item);
    }
  }

  mcps.sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  return { mcps, sources };
}

export async function listProjectTooling(cwd: string): Promise<ProjectTooling> {
  const projectPath = path.resolve(cwd);
  const [mcpResult, skillResult] = await Promise.all([
    listMcps(projectPath),
    listSkills(projectPath),
  ]);
  const sources = [...new Set([...mcpResult.sources, ...skillResult.sources])];
  return {
    projectPath,
    mcps: mcpResult.mcps,
    skills: skillResult.skills,
    sources,
  };
}
