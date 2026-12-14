import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AgentController } from './agent/agent.controller.js';
import { CursorController } from './cursor/cursor.controller.js';
import { OrdersModule } from './orders/orders.module.js';
import { OrchestratorModule } from './orchestrator/orchestrator.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { SessionModule } from './session/session.module.js';
import { WorkSessionsModule } from './work-sessions/work-sessions.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { StorageModule } from './storage/storage.module.js';
import { BuildModule } from './build/build.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),
    StorageModule,
    ProjectsModule,
    OrchestratorModule,
    SessionModule,
    WorkSessionsModule,
    SettingsModule,
    OrdersModule,
    BuildModule,
  ],
  controllers: [AppController, CursorController, AgentController],
  providers: [AppService],
})
export class AppModule {}
