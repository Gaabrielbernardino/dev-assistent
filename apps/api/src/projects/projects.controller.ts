import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type {
  CloneProjectDto,
  CreateBlankProjectDto,
  CreateProjectDto,
  Project,
  SetProjectStageDto,
  UpdateProjectDto,
  WriteProjectFileDto,
} from './project.types.js';
import { ProjectsService } from './projects.service.js';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  list(): Promise<Project[]> {
    return this.projectsService.list();
  }

  @Post()
  create(@Body() body: CreateProjectDto): Promise<Project> {
    return this.projectsService.create(body);
  }

  /** Rotas estáticas antes de :id — evita conflito com parâmetros. */
  @Post('blank')
  createBlank(@Body() body: CreateBlankProjectDto): Promise<Project> {
    return this.projectsService.createBlank(body);
  }

  @Post('clone')
  clone(@Body() body: CloneProjectDto): Promise<Project> {
    return this.projectsService.cloneFromRemote(body);
  }

  /** Árvore de arquivos do projeto ou da cópia isolada da sessão. */
  @Get(':id/tree')
  listTree(
    @Param('id') id: string,
    @Query('workSessionId') workSessionId?: string,
  ): Promise<{
    files: string[];
    dirs: string[];
    ignored: string[];
    total: number;
    truncated: boolean;
  }> {
    return this.projectsService.listProjectTree(id, workSessionId);
  }

  /** Conteúdo de arquivo do projeto (caminho relativo). */
  @Get(':id/files')
  readFile(
    @Param('id') id: string,
    @Query('path') filePath?: string,
    @Query('workSessionId') workSessionId?: string,
  ): Promise<{
    path: string;
    content: string;
    truncated: boolean;
    size: number;
  }> {
    return this.projectsService.readProjectFile(
      id,
      filePath ?? '',
      workSessionId,
    );
  }

  /** Grava arquivo de texto no disco do projeto (cria se não existir). */
  @Put(':id/files')
  writeFile(
    @Param('id') id: string,
    @Body() body: WriteProjectFileDto,
    @Query('workSessionId') workSessionId?: string,
  ): Promise<{ path: string; size: number }> {
    return this.projectsService.writeProjectFile(
      id,
      body ?? { path: '', content: '' },
      workSessionId,
    );
  }

  @Get(':id')
  getById(@Param('id') id: string): Promise<Project> {
    return this.projectsService.getById(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: UpdateProjectDto,
  ): Promise<Project> {
    return this.projectsService.update(id, body);
  }

  @Post(':id/stage')
  setStage(
    @Param('id') id: string,
    @Body() body: SetProjectStageDto,
  ): Promise<Project> {
    return this.projectsService.setStageByIdOrSlug(id, body ?? { stageId: '' });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.projectsService.remove(id);
  }
}
