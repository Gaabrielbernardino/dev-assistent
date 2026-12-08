import { Body, Controller, Get, Put } from '@nestjs/common';
import { SettingsService } from './settings.service.js';
import type { AppSettings, UpdateAppSettingsDto } from './settings.types.js';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  get(): Promise<AppSettings> {
    return this.settingsService.get();
  }

  @Put()
  update(@Body() body: UpdateAppSettingsDto = {}): Promise<AppSettings> {
    return this.settingsService.update(body ?? {});
  }
}
