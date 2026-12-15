import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { SessionModule } from '../session/session.module.js';
import { WorkSessionsModule } from '../work-sessions/work-sessions.module.js';
import { BuildController } from './build.controller.js';
import { BuildService } from './build.service.js';
import { MethodologiesController } from './methodologies.controller.js';
import { MethodologyService } from './methodology.service.js';

@Module({
  imports: [OrdersModule, ProjectsModule, SessionModule, WorkSessionsModule],
  controllers: [BuildController, MethodologiesController],
  providers: [BuildService, MethodologyService],
  exports: [BuildService, MethodologyService],
})
export class BuildModule {}
