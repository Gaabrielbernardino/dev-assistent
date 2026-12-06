import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  CreateProjectDto,
  Project,
  UpdateProjectDto,
} from './project.types.js';
import { ProjectsStore } from './projects.store.js';

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalize(project: Project): Project {
  return {
    ...project,
    localPath: project.localPath ?? null,
    cursorAgentId: project.cursorAgentId ?? null,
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
      cursorAgentId: null,
      createdAt: new Date().toISOString(),
    };

    projects.push(project);
    await this.store.writeAll(projects);
    return project;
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

    const updated: Project = {
      ...current,
      name: nextName,
      speakableAlias: nextAlias,
      slug: nextSlug,
      localPath: nextPath,
    };
    projects[index] = updated;
    await this.store.writeAll(projects);
    return updated;
  }

  async setCursorAgentId(
    slug: string,
    cursorAgentId: string | null,
  ): Promise<Project | null> {
    const projects = await this.store.readAll();
    const index = projects.findIndex((item) => item.slug === slug);
    if (index < 0) return null;

    const updated: Project = {
      ...normalize(projects[index]),
      cursorAgentId,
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
