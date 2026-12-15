import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { Methodology } from './build-methodology.js';
import {
  MethodologyService,
  type ConfirmImportDto,
  type CreateCustomDto,
  type ImportMethodologyDto,
  type PatchMethodologyDto,
} from './methodology.service.js';
import type { StoredMethodology } from './methodology-store.js';

@Controller('methodologies')
export class MethodologiesController {
  constructor(private readonly methodologyService: MethodologyService) {}

  @Get()
  list(): Methodology[] {
    return this.methodologyService.list();
  }

  @Get('proposals')
  listProposals(): Promise<StoredMethodology[]> {
    return this.methodologyService.listProposals();
  }

  @Get(':id/export')
  export(@Param('id') id: string) {
    return this.methodologyService.export(id);
  }

  @Get(':id')
  getById(@Param('id') id: string): Methodology {
    return this.methodologyService.getById(id);
  }

  @Post('import')
  importSkill(@Body() body: ImportMethodologyDto): Promise<StoredMethodology> {
    return this.methodologyService.importSkill(body);
  }

  @Post(':id/confirm-import')
  confirmImport(
    @Param('id') id: string,
    @Body() body: ConfirmImportDto,
  ): Promise<StoredMethodology> {
    return this.methodologyService.confirmImport(id, body ?? {});
  }

  @Post()
  createCustom(@Body() body: CreateCustomDto): Promise<StoredMethodology> {
    return this.methodologyService.createCustom(body);
  }

  @Patch(':id')
  patch(
    @Param('id') id: string,
    @Body() body: PatchMethodologyDto,
  ): Promise<StoredMethodology> {
    return this.methodologyService.patch(id, body ?? {});
  }

  @Post(':id/apply')
  applyToProject(
    @Param('id') id: string,
    @Body()
    body: {
      projectSlug?: string;
      confirm?: boolean;
      stageId?: string;
    },
  ) {
    const projectSlug = body?.projectSlug?.trim();
    if (!projectSlug) {
      throw new BadRequestException('projectSlug é obrigatório');
    }
    return this.methodologyService.applyToProject(projectSlug, id, {
      confirm: body?.confirm,
      stageId: body?.stageId,
    });
  }
}
