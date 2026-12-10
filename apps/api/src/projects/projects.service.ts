import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { isAgentBackendId } from '../agent/backend.js';
import type {
  CloneProjectDto,
  CreateBlankProjectDto,
  CreateProjectDto,
  Project,
  UpdateProjectDto,
} from './project.types.js';
import { ProjectsStore } from './projects.store.js';

const execFileAsync = promisify(execFile);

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
  return {
    ...project,
    localPath: project.localPath ?? null,
    agentProvider,
    providerSessionId,
    cursorAgentId: providerSessionId,
  };
}

@Injectable()
export class ProjectsService {
  private readonly store = new ProjectsStore();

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

    const projects = await this.store.readAll();
    if (projects.some((item) => item.slug === slug)) {
      throw new ConflictException(`Já existe um projeto com slug "${slug}"`);
    }

    const project: Project = {
      id: randomUUID(),
      name,
      slug,
      speakableAlias,
      localPath,
      agentProvider: null,
      providerSessionId: null,
      cursorAgentId: null,
      createdAt: new Date().toISOString(),
    };

    projects.push(project);
    await this.store.writeAll(projects);
    return project;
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
    const localPath = path.join(parentPath, folder);
    await ensureEmptyTarget(localPath);
    await mkdir(localPath, { recursive: true });

    try {
      return await this.create({
        name,
        speakableAlias,
        localPath,
      });
    } catch (error) {
      await rm(localPath, { recursive: true, force: true }).catch(() => undefined);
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

  async update(id: string, dto: UpdateProjectDto): Promise<Project> {
    const projects = await this.store.readAll();
    const index = projects.findIndex((item) => item.id === id);
    if (index < 0) {
      throw new NotFoundException('Projeto não encontrado');
    }

    const current = normalize(projects[index]);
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

    const updated: Project = {
      ...current,
      name: nextName,
      speakableAlias: nextAlias,
      slug: nextSlug,
      localPath: nextPath,
      agentProvider: nextProvider,
    };
    projects[index] = updated;
    await this.store.writeAll(projects);
    return updated;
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
    const projects = await this.store.readAll();
    const index = projects.findIndex((item) => item.slug === slug);
    if (index < 0) return null;

    const updated: Project = {
      ...normalize(projects[index]),
      providerSessionId,
      cursorAgentId: providerSessionId,
    };
    projects[index] = updated;
    await this.store.writeAll(projects);
    return updated;
  }

  async remove(id: string): Promise<void> {
    const projects = await this.store.readAll();
    const next = projects.filter((item) => item.id !== id);
    if (next.length === projects.length) {
      throw new NotFoundException('Projeto não encontrado');
    }
    await this.store.writeAll(next);
  }
}
