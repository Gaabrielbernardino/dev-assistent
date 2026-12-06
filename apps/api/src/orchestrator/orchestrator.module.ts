import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module.js';
import { OrchestratorController } from './orchestrator.controller.js';

@Module({
  imports: [ProjectsModule],
  controllers: [OrchestratorController],
})
export class OrchestratorModule {}
