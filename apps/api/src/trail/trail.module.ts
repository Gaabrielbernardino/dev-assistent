import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { WorkSessionsModule } from '../work-sessions/work-sessions.module.js';
import { TrailController } from './trail.controller.js';
import { TrailService } from './trail.service.js';
import { WorktreeService } from './worktree.service.js';

@Module({
  imports: [ProjectsModule, WorkSessionsModule, OrdersModule],
  controllers: [TrailController],
  providers: [TrailService, WorktreeService],
  exports: [TrailService, WorktreeService],
})
export class TrailModule {}
