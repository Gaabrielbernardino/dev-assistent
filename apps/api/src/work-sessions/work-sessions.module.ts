import { Module, forwardRef } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module.js';
import { SessionModule } from '../session/session.module.js';
import { WorkSessionsController } from './work-sessions.controller.js';
import { WorkSessionsService } from './work-sessions.service.js';

@Module({
  imports: [ProjectsModule, forwardRef(() => SessionModule)],
  controllers: [WorkSessionsController],
  providers: [WorkSessionsService],
  exports: [WorkSessionsService],
})
export class WorkSessionsModule {}
