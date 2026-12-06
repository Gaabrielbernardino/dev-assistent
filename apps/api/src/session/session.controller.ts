import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { listCursorModels, resolveModelSelection } from '../agent/cursor-models.js';
import { SessionService } from './session.service.js';
import type { DeskSessionView, ModelSelection } from './session.types.js';

@Controller('session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  @Get()
  get(): Promise<DeskSessionView> {
    return this.sessionService.getView();
  }

  @Put('model')
  async setModel(
    @Body() body: ModelSelection | { id?: string; params?: ModelSelection['params'] } = {},
  ): Promise<DeskSessionView> {
    const apiKey = process.env.CURSOR_API_KEY?.trim() || null;
    const preferred =
      typeof body?.id === 'string' && body.id.trim()
        ? {
            id: body.id.trim(),
            params: Array.isArray(body.params) ? body.params : undefined,
          }
        : null;

    const resolved = await resolveModelSelection({
      preferred,
      apiKey,
    });

    // Valida contra catálogo quando possível.
    const { models } = await listCursorModels(apiKey);
    const exists = models.some((model) => model.id === resolved.id);
    const selection = exists ? resolved : preferred;

    return this.sessionService.setModelSelection(selection);
  }

  @Delete()
  clear(): Promise<DeskSessionView> {
    return this.sessionService.clear();
  }
}
