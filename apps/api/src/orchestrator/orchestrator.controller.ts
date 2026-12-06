import { Body, Controller, Post } from '@nestjs/common';
import { ProjectsService } from '../projects/projects.service.js';
import {
  interpretUtterance,
  type InterpretRequest,
  type InterpretResponse,
} from './orchestrator.client.js';

@Controller('interpret')
export class OrchestratorController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  async interpret(
    @Body() body: { utterance: string; source?: 'voice' | 'text' | 'device' },
  ): Promise<InterpretResponse> {
    const projects = await this.projectsService.list();
    const payload: InterpretRequest = {
      utterance: body.utterance ?? '',
      source: body.source ?? 'text',
      projects: projects.map((project) => ({
        slug: project.slug,
        name: project.name,
        speakableAlias: project.speakableAlias,
      })),
    };
    return interpretUtterance(payload);
  }
}
