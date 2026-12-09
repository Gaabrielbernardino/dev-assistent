import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type {
  CloneProjectDto,
  CreateBlankProjectDto,
  CreateProjectDto,
  Project,
  UpdateProjectDto,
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

  @Post('blank')
  createBlank(@Body() body: CreateBlankProjectDto): Promise<Project> {
    return this.projectsService.createBlank(body);
  }

  @Post('clone')
  clone(@Body() body: CloneProjectDto): Promise<Project> {
    return this.projectsService.cloneFromRemote(body);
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

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.projectsService.remove(id);
  }
}
