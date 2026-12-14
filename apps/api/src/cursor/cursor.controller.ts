import { Controller, Get } from '@nestjs/common';
import { listCursorModels } from '../agent/cursor-models.js';

/** Legado: preferir `GET /agent/models?provider=cursor`. */
@Controller('cursor')
export class CursorController {
  @Get('models')
  async listModels() {
    const { models, source } = await listCursorModels(null);
    return { models, source };
  }
}
