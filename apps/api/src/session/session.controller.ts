import { Controller, Delete, Get } from '@nestjs/common';
import { SessionService } from './session.service.js';
import type { DeskSessionView } from './session.types.js';

@Controller('session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  @Get()
  get(): Promise<DeskSessionView> {
    return this.sessionService.getView();
  }

  @Delete()
  clear(): Promise<DeskSessionView> {
    return this.sessionService.clear();
  }
}
