import { Controller, Get } from '@nestjs/common';
import { listCursorModels } from '../agent/cursor-models.js';

@Controller('cursor')
export class CursorController {
  @Get('models')
  async listModels() {
    const apiKey = process.env.CURSOR_API_KEY?.trim() || null;
    const { models, source } = await listCursorModels(apiKey);
    return { models, source };
  }
}
