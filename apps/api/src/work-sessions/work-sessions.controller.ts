import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type {
  CreateWorkSessionDto,
  WorkSession,
} from './work-session.types.js';
import { WorkSessionsService } from './work-sessions.service.js';

@Controller('work-sessions')
export class WorkSessionsController {
  constructor(private readonly workSessionsService: WorkSessionsService) {}

  @Get()
  list(
    @Query('projectSlug') projectSlug?: string,
  ): Promise<WorkSession[]> {
    return this.workSessionsService.list(projectSlug);
  }

  @Get(':id')
  getById(@Param('id') id: string): Promise<WorkSession> {
    return this.workSessionsService.getById(id);
  }

  @Post()
  create(@Body() body: CreateWorkSessionDto): Promise<WorkSession> {
    return this.workSessionsService.create(body);
  }

  /** Mantém o projeto; limpa contexto LLM e abre sessão de trabalho nova. */
  @Post('reset-context')
  resetContext(): Promise<WorkSession> {
    return this.workSessionsService.resetContext();
  }

  @Post(':id/activate')
  activate(@Param('id') id: string): Promise<WorkSession> {
    return this.workSessionsService.activate(id);
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
  ): Promise<{ ok: true; activatedId: string | null }> {
    return this.workSessionsService.remove(id);
  }
}
