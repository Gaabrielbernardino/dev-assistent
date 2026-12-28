import { Module } from '@nestjs/common';
import { ProjectLanes } from './project-lanes.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';
import { WorktreeService } from './worktree.service.js';

@Module({
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectLanes, WorktreeService],
  exports: [ProjectsService, ProjectLanes, WorktreeService],
})
export class ProjectsModule {}
