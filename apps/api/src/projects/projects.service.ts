import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  access,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { isAgentBackendId } from '../agent/backend.js';
import {
  getMethodology,
  getStage,
  inferAutoStage,
} from '../build/build-methodology.js';
import type {
  CloneProjectDto,
  CreateBlankProjectDto,
  CreateProjectDto,
  Project,
  SetProjectStageDto,
  UpdateProjectDto,
  WriteProjectFileDto,
} from './project.types.js';
import { isWorktreeOnDisk } from '../agent/git-worktrees.js';
import { WorkSessionsStore } from '../work-sessions/work-sessions.store.js';
import { ProjectsStore } from './projects.store.js';

const execFileAsync = promisify(execFile);

/** Teto de leitura/escrita de arquivo de projeto na mesa. */
export const PROJECT_FILE_MAX_BYTES = 512 * 1024;

/** Máximo de arquivos+pastas na árvore do projeto (painel Mesa). */
export const PROJECT_TREE_MAX_FILES = 4000;

/** Nunca listar na árvore da mesa. */
const TREE_HIDDEN_DIRS = new Set(['.git']);

/**
 * Pastas pesadas: entram na árvore, mas só 1 nível de filhos
 * (ex.: `node_modules/lodash`, sem descer o pacote inteiro).
 */
const TREE_SHALLOW_DIRS = new Set([
  'node_modules',
  '.next',
  'dist',
  'build',
  'coverage',
  '.turbo',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.idea',
  '.vs',
  '.pytest_cache',
]);

/**
 * Resolve caminho relativo seguro dentro de `root`.
 * Bloqueia absoluto, NUL, `..` e path traversal.
 */
export function resolveSafeProjectFilePath(
  root: string,
  relativePath: string,
): { absolute: string; cleaned: string } {
  const raw = relativePath?.trim().replace(/\\/g, '/') ?? '';
  if (!raw || raw.includes('\0') || path.isAbsolute(raw)) {
    throw new BadRequestException('Caminho de arquivo inválido');
  }
  const cleaned = raw.replace(/^\.\//, '');
  if (
    cleaned.split('/').some((part) => part === '..' || part === '') ||
    cleaned.includes('..')
  ) {
    throw new BadRequestException('Caminho de arquivo inválido');
  }
  const absolute = path.resolve(root, cleaned);
  const rel = path.relative(root, absolute);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new BadRequestException('Arquivo fora do projeto');
  }
  return { absolute, cleaned: cleaned.replace(/\\/g, '/') };
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function assertAbsoluteDir(input: string, label: string): string {
  const resolved = path.resolve(input.trim());
  if (!path.isAbsolute(resolved)) {
    throw new BadRequestException(`${label} deve ser um caminho absoluto`);
  }
  return resolved;
}

async function assertExistingDir(dir: string, label: string): Promise<void> {
  try {
    const info = await stat(dir);
    if (!info.isDirectory()) {
      throw new BadRequestException(`${label} não é uma pasta`);
    }
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') {
      throw new BadRequestException(`${label} não existe`);
    }
    throw error;
  }
}

function folderNameFromRepoUrl(repoUrl: string): string {
  const cleaned = repoUrl
    .trim()
    .replace(/[\\/]+$/, '')
    .replace(/\.git$/i, '');
  const parts = cleaned.split(/[\\/:]/);
  const last = parts[parts.length - 1]?.trim() || '';
  const slug = slugify(last);
  if (!slug) {
    throw new BadRequestException('Não foi possível derivar o nome do repositório');
  }
  return slug;
}

function isLikelyGitRemote(repoUrl: string): boolean {
  const value = repoUrl.trim();
  if (!value) return false;
  if (/^https?:\/\//i.test(value)) return true;
  if (/^git@[\w.-]+:/.test(value)) return true;
  if (/^ssh:\/\//i.test(value)) return true;
  if (/^file:\/\//i.test(value)) return true;
  // Remote local (ex.: bare repo em disco) — caminho absoluto.
  if (path.isAbsolute(value)) return true;
  return false;
}

/** Garante `.git` local — a mesa (undo, status, passos) espera um repo. */
async function ensureGitRepo(dir: string): Promise<void> {
  try {
    await access(path.join(dir, '.git'));
    return;
  } catch {
    // init abaixo
  }
  try {
    await execFileAsync('git', ['init'], {
      cwd: dir,
      windowsHide: true,
      timeout: 30_000,
    });
  } catch (error) {
    const detail = String(
      (error as { stderr?: string; message?: string }).stderr ??
        (error as { message?: string }).message ??
        'falha no git init',
    ).trim();
    throw new BadRequestException(
      detail
        ? `Não foi possível inicializar git em ${dir}: ${detail.slice(0, 240)}`
        : `Não foi possível inicializar git em ${dir}`,
    );
  }
}

async function ensureEmptyTarget(targetPath: string): Promise<void> {
  try {
    await access(targetPath);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') return;
    throw error;
  }
  const entries = await readdir(targetPath);
  if (entries.length > 0) {
    throw new ConflictException(`A pasta já existe e não está vazia: ${targetPath}`);
  }
}

function normalize(project: Project): Project {
  const providerSessionId =
    project.providerSessionId ?? project.cursorAgentId ?? null;
  const rawProvider = project.agentProvider;
  const agentProvider =
    typeof rawProvider === 'string' && isAgentBackendId(rawProvider)
      ? rawProvider
      : null;
  const methodologyId = project.methodologyId?.trim() || 'auto';
  // Projetos antigos sem campo: idea (mais restritivo; usuário avança explicitamente).
  const currentStageId = project.currentStageId?.trim() || 'idea';
  return {
    ...project,
    localPath: project.localPath ?? null,
    agentProvider,
    providerSessionId,
    cursorAgentId: providerSessionId,
    methodologyId,
    currentStageId,
    stageHistory: Array.isArray(project.stageHistory) ? project.stageHistory : [],
  };
}

@Injectable()
export class ProjectsService {
  constructor(
    @Optional() private readonly store: ProjectsStore = new ProjectsStore(),
    // Store direto: WorkSessionsService depende deste serviço (ciclo).
    @Optional()
    private readonly workSessions: WorkSessionsStore = new WorkSessionsStore(),
  ) {}

  async list(): Promise<Project[]> {
    const projects = await this.store.readAll();
    return projects
      .map(normalize)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  async getById(id: string): Promise<Project> {
    const projects = await this.store.readAll();
    const project = projects.find((item) => item.id === id);
    if (!project) {
      throw new NotFoundException('Projeto não encontrado');
    }
    return normalize(project);
  }

  async getBySlug(slug: string): Promise<Project | null> {
    const projects = await this.store.readAll();
    const project = projects.find((item) => item.slug === slug);
    return project ? normalize(project) : null;
  }

  async create(dto: CreateProjectDto): Promise<Project> {
    const name = dto.name?.trim();
    const speakableAlias = dto.speakableAlias?.trim();
    if (!name || !speakableAlias) {
      throw new BadRequestException('name e speakableAlias são obrigatórios');
    }

    const slug = slugify(dto.slug?.trim() || name);
    if (!slug) {
      throw new BadRequestException('slug inválido');
    }

    const localPath = dto.localPath?.trim() || null;

    const now = new Date().toISOString();
    let repoEmpty = true;
    if (localPath) {
      try {
        const entries = await readdir(localPath);
        repoEmpty = entries.every((name) =>
          ['.git', '.gitignore', '.DS_Store', 'Thumbs.db'].includes(name),
        );
      } catch {
        repoEmpty = true;
      }
    }
    const stageId = inferAutoStage(repoEmpty);
    const project: Project = {
      id: randomUUID(),
      name,
      slug,
      speakableAlias,
      localPath,
      agentProvider: null,
      providerSessionId: null,
      cursorAgentId: null,
      methodologyId: 'auto',
      currentStageId: stageId,
      stageHistory: [{ stageId, enteredAt: now, approvedBy: 'user' }],
      createdAt: now,
    };

    // Checagem de slug e gravação no mesmo passo: duas criações simultâneas não
    // podem passar as duas nem uma apagar a outra.
    await this.store.update((projects) => {
      if (projects.some((item) => item.slug === slug)) {
        throw new ConflictException(`Já existe um projeto com slug "${slug}"`);
      }
      return [...projects, project];
    });
    return normalize(project);
  }

  async createBlank(dto: CreateBlankProjectDto): Promise<Project> {
    const name = dto.name?.trim();
    if (!name) {
      throw new BadRequestException('name é obrigatório');
    }
    const speakableAlias =
      dto.speakableAlias?.trim() || name.replace(/[-_]+/g, ' ');
    const parentPath = assertAbsoluteDir(dto.parentPath ?? '', 'parentPath');
    await assertExistingDir(parentPath, 'parentPath');

    const folder = slugify(name);
    if (!folder) {
      throw new BadRequestException('name inválido para pasta');
    }
    // Se o parent já é a pasta do projeto (ex.: …/teste-app + name teste-app),
    // não aninha teste-app/teste-app.
    const parentIsProjectFolder =
      path.basename(parentPath).toLowerCase() === folder.toLowerCase();
    const localPath = parentIsProjectFolder
      ? parentPath
      : path.join(parentPath, folder);
    const createdFolder = !parentIsProjectFolder;
    if (createdFolder) {
      await ensureEmptyTarget(localPath);
      await mkdir(localPath, { recursive: true });
    } else {
      await assertExistingDir(localPath, 'parentPath');
    }

    try {
      await ensureGitRepo(localPath);
      return await this.create({
        name,
        speakableAlias,
        localPath,
      });
    } catch (error) {
      if (createdFolder) {
        await rm(localPath, { recursive: true, force: true }).catch(
          () => undefined,
        );
      }
      throw error;
    }
  }

  async cloneFromRemote(dto: CloneProjectDto): Promise<Project> {
    const repoUrl = dto.repoUrl?.trim();
    if (!repoUrl || !isLikelyGitRemote(repoUrl)) {
      throw new BadRequestException(
        'repoUrl inválida (use https://, git@ ou ssh://)',
      );
    }
    const parentPath = assertAbsoluteDir(dto.parentPath ?? '', 'parentPath');
    await assertExistingDir(parentPath, 'parentPath');

    const folder = dto.name?.trim()
      ? slugify(dto.name.trim())
      : folderNameFromRepoUrl(repoUrl);
    if (!folder) {
      throw new BadRequestException('name inválido para pasta');
    }
    const displayName = dto.name?.trim() || folder;
    const speakableAlias =
      dto.speakableAlias?.trim() || displayName.replace(/[-_]+/g, ' ');
    const localPath = path.join(parentPath, folder);
    await ensureEmptyTarget(localPath);

    try {
      await execFileAsync('git', ['clone', '--', repoUrl, localPath], {
        cwd: parentPath,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 300_000,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_EDITOR:
            process.env.GIT_EDITOR ||
            (process.platform === 'win32'
              ? 'C:\\Program Files\\Git\\usr\\bin\\true.exe'
              : 'true'),
          GIT_PAGER: 'cat',
          PAGER: 'cat',
        },
      });
    } catch (error) {
      await rm(localPath, { recursive: true, force: true }).catch(() => undefined);
      const err = error as {
        stderr?: string | Buffer;
        message?: string;
      };
      const detail = String(err.stderr ?? err.message ?? 'falha no git clone').trim();
      throw new BadRequestException(
        detail ? `Falha ao clonar: ${detail.slice(0, 400)}` : 'Falha ao clonar',
      );
    }

    try {
      return await this.create({
        name: displayName,
        speakableAlias,
        localPath,
      });
    } catch (error) {
      await rm(localPath, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Caminho local pronto para executar: desfaz nest `slug/slug`, cria pasta se
   * faltar, garante `git init`, e persiste o path corrigido.
   */
  async resolveExecutionPath(project: Project): Promise<string> {
    const raw = project.localPath?.trim();
    if (!raw) {
      throw new BadRequestException(
        `O projeto ${project.slug} não tem pasta local configurada.`,
      );
    }
    let localPath = path.resolve(raw);
    const base = path.basename(localPath);
    const parent = path.dirname(localPath);
    if (path.basename(parent).toLowerCase() === base.toLowerCase()) {
      // …/teste-app/teste-app → …/teste-app
      try {
        await access(path.join(localPath, '.git'));
      } catch {
        localPath = parent;
      }
    }

    try {
      await assertExistingDir(localPath, 'localPath');
    } catch {
      await mkdir(localPath, { recursive: true });
    }
    await ensureGitRepo(localPath);

    if (localPath !== path.resolve(raw)) {
      await this.update(project.id, { localPath });
    }
    return localPath;
  }

  /**
   * Lê, altera e grava um projeto numa única operação serializada — ler e gravar
   * em passos separados perdia atualizações simultâneas.
   */
  private async mutateProject(
    matches: (project: Project) => boolean,
    change: (current: Project, all: Project[]) => Project,
  ): Promise<Project | null> {
    let result: Project | null = null;
    await this.store.update((projects) => {
      const index = projects.findIndex(matches);
      if (index < 0) return projects;
      result = change(normalize(projects[index]), projects);
      return projects.map((item, i) => (i === index ? result! : item));
    });
    return result;
  }

  async update(id: string, dto: UpdateProjectDto): Promise<Project> {
    const updated = await this.mutateProject(
      (item) => item.id === id,
      (current, projects) => this.applyUpdate(current, dto, projects),
    );
    if (!updated) throw new NotFoundException('Projeto não encontrado');
    return normalize(updated);
  }

  private applyUpdate(
    current: Project,
    dto: UpdateProjectDto,
    projects: Project[],
  ): Project {
    const id = current.id;
    const nextName = dto.name?.trim() ?? current.name;
    const nextAlias = dto.speakableAlias?.trim() ?? current.speakableAlias;
    const nextSlug = dto.slug ? slugify(dto.slug) : current.slug;
    const nextPath =
      dto.localPath === undefined
        ? current.localPath
        : dto.localPath?.trim() || null;

    if (!nextName || !nextAlias || !nextSlug) {
      throw new BadRequestException('Dados inválidos');
    }

    if (projects.some((item) => item.slug === nextSlug && item.id !== id)) {
      throw new ConflictException(`Já existe um projeto com slug "${nextSlug}"`);
    }

    let nextProvider = current.agentProvider;
    if (dto.agentProvider !== undefined) {
      if (dto.agentProvider === null) {
        nextProvider = null;
      } else if (isAgentBackendId(dto.agentProvider)) {
        nextProvider = dto.agentProvider;
      } else {
        throw new BadRequestException('agentProvider inválido');
      }
    }

    let methodologyId = current.methodologyId;
    if (dto.methodologyId !== undefined) {
      const next = dto.methodologyId.trim();
      if (!getMethodology(next)) {
        throw new BadRequestException(`Metodologia desconhecida: ${next}`);
      }
      methodologyId = next;
    }

    return {
      ...current,
      name: nextName,
      speakableAlias: nextAlias,
      slug: nextSlug,
      localPath: nextPath,
      agentProvider: nextProvider,
      methodologyId,
      currentStageId:
        methodologyId === current.methodologyId
          ? current.currentStageId
          : (getMethodology(methodologyId)?.stages[0]?.id ?? 'idea'),
    };
  }

  async setStageByIdOrSlug(idOrSlug: string, dto: SetProjectStageDto): Promise<Project> {
    const stageId = dto.stageId?.trim();
    if (!stageId) throw new BadRequestException('stageId é obrigatório');

    const updated = await this.mutateProject(
      (item) => item.id === idOrSlug || item.slug === idOrSlug,
      (current) => {
        const stage = getStage(current.methodologyId, stageId);
        if (!stage) {
          throw new BadRequestException(
            `Etapa “${stageId}” não existe na metodologia ${current.methodologyId}.`,
          );
        }
        if (current.currentStageId === stageId) return current;
        return {
          ...current,
          currentStageId: stageId,
          stageHistory: [
            ...current.stageHistory,
            {
              stageId,
              enteredAt: new Date().toISOString(),
              approvedBy: dto.fromSuggestion ? 'inferred_confirmed' : 'user',
            },
          ],
        };
      },
    );
    if (!updated) throw new NotFoundException('Projeto não encontrado');
    return normalize(updated);
  }

  async setCursorAgentId(
    slug: string,
    cursorAgentId: string | null,
  ): Promise<Project | null> {
    return this.setProviderSessionId(slug, cursorAgentId);
  }

  async setProviderSessionId(
    slug: string,
    providerSessionId: string | null,
  ): Promise<Project | null> {
    return this.mutateProject(
      (item) => item.slug === slug,
      (current) => ({
        ...current,
        providerSessionId,
        cursorAgentId: providerSessionId,
      }),
    );
  }

  /**
   * Pasta cujos arquivos a sessão vê: a do projeto ou a cópia isolada dela.
   * Na dúvida falha, em vez de ler ou gravar na pasta errada.
   */
  private async resolveFilesRoot(
    project: Project,
    workSessionId?: string | null,
  ): Promise<string> {
    const id = workSessionId?.trim();
    if (!id) return this.resolveExecutionPath(project);
    const session = (await this.workSessions.readAll()).find(
      (item) => item.id === id,
    );
    if (!session || session.projectSlug !== project.slug) {
      throw new NotFoundException('Sessão não encontrada neste projeto');
    }
    if (!session.worktree) return this.resolveExecutionPath(project);
    if (!(await isWorktreeOnDisk(session.worktree))) {
      throw new ConflictException(
        'A cópia isolada desta sessão não está no disco. Ela é recriada quando você enviar a próxima solicitação.',
      );
    }
    return session.worktree.cwd;
  }

  private async findProjectOrThrow(idOrSlug: string): Promise<Project> {
    const projects = await this.store.readAll();
    const project = projects.find(
      (item) => item.id === idOrSlug || item.slug === idOrSlug,
    );
    if (!project) throw new NotFoundException('Projeto não encontrado');
    return normalize(project);
  }

  /**
   * Lista arquivos/pastas do projeto (caminhos relativos).
   * Pastas pesadas (node_modules, .git, …) aparecem com profundidade 1.
   * `ignored` = paths cobertos pelo .gitignore (via `git check-ignore`).
   */
  async listProjectTree(
    idOrSlug: string,
    workSessionId?: string | null,
  ): Promise<{
    files: string[];
    dirs: string[];
    ignored: string[];
    total: number;
    truncated: boolean;
  }> {
    const project = await this.findProjectOrThrow(idOrSlug);
    const root = await this.resolveFilesRoot(project, workSessionId);
    const files: string[] = [];
    const dirs: string[] = [];
    let truncated = false;
    let entryCount = 0;

    const bump = (): boolean => {
      entryCount += 1;
      if (entryCount >= PROJECT_TREE_MAX_FILES) {
        truncated = true;
        return true;
      }
      return false;
    };

    async function walk(
      dir: string,
      relPrefix: string,
      shallow: boolean,
    ): Promise<void> {
      if (truncated) return;
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (truncated) return;
        if (entry.name === '.' || entry.name === '..') continue;
        const nextRel = relPrefix
          ? `${relPrefix}/${entry.name}`
          : entry.name;
        const rel = nextRel.replace(/\\/g, '/');

        if (entry.isDirectory()) {
          if (TREE_HIDDEN_DIRS.has(entry.name)) continue;
          dirs.push(rel);
          if (bump()) return;
          if (shallow) continue;
          const childShallow = TREE_SHALLOW_DIRS.has(entry.name);
          await walk(path.join(dir, entry.name), nextRel, childShallow);
          continue;
        }
        if (!entry.isFile()) continue;
        if (shallow) continue;
        files.push(rel);
        if (bump()) return;
      }
    }

    await walk(root, '', false);
    const ignored = await this.collectGitIgnored(root, [...dirs, ...files]);
    return {
      files,
      dirs,
      ignored,
      total: files.length + dirs.length,
      truncated,
    };
  }

  /** Paths ignorados pelo git (gitignore / exclude). */
  private collectGitIgnored(
    cwd: string,
    paths: string[],
  ): Promise<string[]> {
    if (paths.length === 0) return Promise.resolve([]);
    return new Promise((resolve) => {
      const child = spawn('git', ['check-ignore', '-z', '--stdin'], {
        cwd,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      let stdout = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.on('error', () => resolve([]));
      child.on('close', () => {
        resolve(
          stdout
            .split('\0')
            .map((p) => p.trim().replace(/\\/g, '/'))
            .filter(Boolean),
        );
      });
      try {
        child.stdin.write(`${paths.join('\0')}\0`);
        child.stdin.end();
      } catch {
        resolve([]);
      }
    });
  }

  /**
   * Lê arquivo de texto do disco do projeto (caminho relativo).
   * Bloqueia path traversal e binários grandes.
   */
  async readProjectFile(
    idOrSlug: string,
    relativePath: string,
    workSessionId?: string | null,
  ): Promise<{
    path: string;
    content: string;
    truncated: boolean;
    size: number;
  }> {
    const project = await this.findProjectOrThrow(idOrSlug);
    const root = await this.resolveFilesRoot(project, workSessionId);
    const { absolute, cleaned } = resolveSafeProjectFilePath(
      root,
      relativePath,
    );
    try {
      const info = await stat(absolute);
      if (!info.isFile()) {
        throw new BadRequestException('Caminho não é um arquivo');
      }
      const buf = await readFile(absolute);
      const truncated = buf.byteLength > PROJECT_FILE_MAX_BYTES;
      const slice = truncated
        ? buf.subarray(0, PROJECT_FILE_MAX_BYTES)
        : buf;
      // Heurística simples de binário
      const sample = slice.subarray(0, Math.min(800, slice.byteLength));
      if (sample.includes(0)) {
        throw new BadRequestException('Arquivo binário — não dá para abrir aqui');
      }
      return {
        path: cleaned,
        content: slice.toString('utf8'),
        truncated,
        size: info.size,
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        throw new NotFoundException(`Arquivo não encontrado: ${cleaned}`);
      }
      throw error;
    }
  }

  /**
   * Grava arquivo de texto no disco do projeto (cria se não existir).
   * Não loga o conteúdo (pode ser secret / .env).
   */
  async writeProjectFile(
    idOrSlug: string,
    dto: WriteProjectFileDto,
    workSessionId?: string | null,
  ): Promise<{ path: string; size: number }> {
    const project = await this.findProjectOrThrow(idOrSlug);
    const root = await this.resolveFilesRoot(project, workSessionId);
    const { absolute, cleaned } = resolveSafeProjectFilePath(
      root,
      dto?.path ?? '',
    );
    if (typeof dto?.content !== 'string') {
      throw new BadRequestException('content deve ser string');
    }
    const payload = Buffer.from(dto.content, 'utf8');
    if (payload.byteLength > PROJECT_FILE_MAX_BYTES) {
      throw new BadRequestException(
        `Arquivo acima do limite (${PROJECT_FILE_MAX_BYTES} bytes)`,
      );
    }

    try {
      const info = await stat(absolute);
      if (info.isDirectory()) {
        throw new BadRequestException('Caminho é uma pasta');
      }
      if (info.isFile()) {
        const existing = await readFile(absolute);
        const sample = existing.subarray(
          0,
          Math.min(800, existing.byteLength),
        );
        if (sample.includes(0)) {
          throw new BadRequestException(
            'Arquivo binário — não dá para editar aqui',
          );
        }
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const err = error as NodeJS.ErrnoException;
      if (err.code !== 'ENOENT') throw error;
      // arquivo novo — ok
    }

    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, payload);
    return { path: cleaned, size: payload.byteLength };
  }

  async remove(id: string): Promise<void> {
    await this.store.update((projects) => {
      const next = projects.filter((item) => item.id !== id);
      if (next.length === projects.length) {
        throw new NotFoundException('Projeto não encontrado');
      }
      return next;
    });
  }
}
