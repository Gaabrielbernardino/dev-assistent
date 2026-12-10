import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { TrailService } from './trail.service.js';

@Controller('trail')
export class TrailController {
  constructor(private readonly trailService: TrailService) {}

  @Get('board')
  getBoard(@Query('projectSlug') projectSlug?: string) {
    return this.trailService.getBoard(projectSlug ?? '');
  }

  /** Fatia B: cria/reusa worktree + branch `da/...` para a sessão. */
  @Post('workers/:workSessionId/worktree')
  ensureWorktree(@Param('workSessionId') workSessionId: string) {
    return this.trailService.ensureWorktree(workSessionId);
  }

  /**
   * Remove worktree. Com `?force=1` descarta dirty (alto impacto —
   * a mesa deve confirmar antes).
   */
  @Delete('workers/:workSessionId/worktree')
  removeWorktree(
    @Param('workSessionId') workSessionId: string,
    @Query('force') force?: string,
  ) {
    const forced = force === '1' || force === 'true';
    return this.trailService.removeWorktree(workSessionId, forced);
  }
}
