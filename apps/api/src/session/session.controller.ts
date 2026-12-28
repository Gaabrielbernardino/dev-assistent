import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { GitBranchList } from '../agent/git-branches.js';
import type {
  ConflictBlockChoice,
  ConflictFileView,
  ConflictStatus,
} from '../agent/git-conflicts.js';
import type { GitRunResult } from '../agent/git-runner.js';
import type { ProjectTooling } from '../agent/project-tooling.js';
import { isAgentBackendId } from '../agent/backend.js';
import { resolveModelSelection } from '../agent/cursor-models.js';
import {
  listProviderModels,
  sanitizePreferredSelection,
} from '../agent/provider-models.js';
import { resolveAgentBackendId } from '../agent/backends/registry.js';
import { SessionService } from './session.service.js';
import type { DeskSessionView, ModelSelection } from './session.types.js';

@Controller('session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  @Get()
  get(): Promise<DeskSessionView> {
    return this.sessionService.getView();
  }

  @Get('branches')
  listBranches(
    @Query('refresh') refresh?: string,
  ): Promise<GitBranchList> {
    const fetch =
      refresh === '1' ||
      refresh === 'true' ||
      refresh === 'yes';
    return this.sessionService.listBranches({ fetch });
  }

  @Put('branch')
  checkoutBranch(
    @Body() body: { name?: string } = {},
  ): Promise<DeskSessionView> {
    return this.sessionService.checkoutBranch(String(body?.name ?? ''));
  }

  @Post('git')
  runGit(
    @Body()
    body: { action?: string; input?: string; argv?: string[] } = {},
  ): Promise<GitRunResult> {
    return this.sessionService.runGit(body);
  }

  @Get('git/conflicts')
  listConflicts(): Promise<ConflictStatus> {
    return this.sessionService.listConflicts();
  }

  @Get('git/conflicts/file')
  getConflictFile(
    @Query('path') filePath?: string,
  ): Promise<ConflictFileView> {
    return this.sessionService.getConflictFile(String(filePath ?? ''));
  }

  @Post('git/conflicts/resolve')
  resolveConflict(
    @Body()
    body: {
      path?: string;
      choice?: 'ours' | 'theirs';
      blockChoices?: Record<string, ConflictBlockChoice>;
      content?: string;
    } = {},
  ): Promise<{ ok: true; path: string; status: ConflictStatus }> {
    return this.sessionService.resolveConflict(body);
  }

  @Post('git/conflicts/continue')
  continueConflicts(): Promise<{
    ok: boolean;
    summary: string;
    status: ConflictStatus;
  }> {
    return this.sessionService.continueConflicts();
  }

  @Post('git/conflicts/abort')
  abortConflicts(): Promise<{
    ok: boolean;
    summary: string;
    status: ConflictStatus;
  }> {
    return this.sessionService.abortConflictOp();
  }

  @Get('tooling')
  listTooling(): Promise<ProjectTooling> {
    return this.sessionService.listTooling();
  }

  @Put('model')
  async setModel(
    @Body() body: ModelSelection | { id?: string; params?: ModelSelection['params'] } = {},
  ): Promise<DeskSessionView> {
    const preferred =
      typeof body?.id === 'string' && body.id.trim()
        ? {
            id: body.id.trim(),
            params: Array.isArray(body.params) ? body.params : undefined,
          }
        : null;

    const session = await this.sessionService.getView();
    const provider = resolveAgentBackendId(session.agentProvider);
    const { models } = await listProviderModels(provider);

    if (provider === 'cursor') {
      const resolved = await resolveModelSelection({ preferred });
      const exists = models.some((model) => model.id === resolved.id);
      return this.sessionService.setModelSelection(
        exists ? resolved : preferred,
      );
    }

    const sanitized = sanitizePreferredSelection(preferred, models);
    if (!sanitized) {
      throw new BadRequestException(
        'Modelo inválido para o agente ativo. Escolha um do catálogo.',
      );
    }
    return this.sessionService.setModelSelection(sanitized);
  }

  @Put('provider')
  async setProvider(
    @Body() body: { id?: string | null } = {},
  ): Promise<DeskSessionView> {
    const raw = body?.id;
    if (raw === null || raw === undefined || raw === '') {
      return this.sessionService.setAgentProvider(null);
    }
    const id = String(raw).trim().toLowerCase();
    if (!isAgentBackendId(id)) {
      throw new BadRequestException(
        'Provider inválido. Use cursor, antigravity, claude-code, codex ou ollama.',
      );
    }
    return this.sessionService.setAgentProvider(id);
  }

  @Put('routing')
  setRouting(
    @Body() body: { mode?: unknown; preference?: unknown } = {},
  ): Promise<DeskSessionView> {
    return this.sessionService.setRouting({
      mode: body?.mode,
      preference: body?.preference,
    });
  }

  @Delete()
  clear(): Promise<DeskSessionView> {
    return this.sessionService.clear();
  }
}
