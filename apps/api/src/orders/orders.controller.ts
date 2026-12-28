import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type {
  AnswerAskDto,
  ConfirmOrderDto,
  CreateOrderAttachmentDto,
  CreateOrderDto,
  DeferOrderDto,
  FileDiff,
  Order,
  OrderChanges,
  OrderInbox,
  ProjectActivity,
} from './order.types.js';
import type { AuditTrailExport } from './audit-export.js';
import type { ReliabilityMetrics } from '../metrics/reliability.js';
import { fetchUrlAsAttachment } from './fetch-url-attachment.js';
import { OrdersService } from './orders.service.js';
import type { SubAgentRequest, SubAgentResult } from '../agent/sub-agents.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  list(
    @Query('projectSlug') projectSlug?: string,
    @Query('workSessionId') workSessionId?: string,
    @Query('status') status?: string,
  ): Promise<Order[]> {
    const allowed = new Set([
      'accepted_stub',
      'needs_confirmation',
      'running',
      'done',
      'failed',
      'cancelled',
      'undone',
      'error',
      'rejected',
    ]);
    const normalizedStatus = status?.trim();
    return this.ordersService.list({
      projectSlug: projectSlug?.trim() || undefined,
      workSessionId: workSessionId?.trim() || undefined,
      status:
        normalizedStatus && allowed.has(normalizedStatus)
          ? (normalizedStatus as Order['status'])
          : undefined,
    });
  }

  /** Inbox priorizada (confirmações + erros + adiados), agrupada por projeto. */
  @Get('inbox')
  inbox(): Promise<OrderInbox> {
    return this.ordersService.inbox();
  }

  /** Limpa a inbox: rejeita confirmações e dispensa falhas (sem executar). */
  @Post('inbox/clear')
  clearInbox(): Promise<{
    cleared: number;
    rejected: number;
    dismissed: number;
  }> {
    return this.ordersService.clearInbox();
  }

  /** Export da trilha de decisões/eventos (sem segredos/paths). */
  @Get('export/audit-trail')
  exportAuditTrail(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('projectSlug') projectSlug?: string,
  ): Promise<AuditTrailExport> {
    return this.ordersService.exportAuditTrail({
      from: from?.trim() || null,
      to: to?.trim() || null,
      projectSlug: projectSlug?.trim() || null,
    });
  }

  /** Métricas de confiabilidade agregadas (sem dados sensíveis). */
  @Get('metrics/reliability')
  reliabilityMetrics(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('projectSlug') projectSlug?: string,
  ): Promise<ReliabilityMetrics> {
    return this.ordersService.reliabilityMetrics({
      from: from?.trim() || null,
      to: to?.trim() || null,
      projectSlug: projectSlug?.trim() || null,
    });
  }

  /**
   * Baixa uma URL pública e devolve payload de anexo (base64).
   * Usado pelo @ no composer da mesa (anexo da web).
   */
  @Post('attachments/from-url')
  attachmentFromUrl(
    @Body() body: { url?: string },
  ): Promise<CreateOrderAttachmentDto & { size: number; url: string }> {
    return fetchUrlAsAttachment(body?.url ?? '');
  }

  /** Quem está usando a pasta da sessão, a fila de espera e o que roda em paralelo. */
  @Get('activity')
  activity(
    @Query('projectSlug') projectSlug?: string,
    @Query('workSessionId') workSessionId?: string,
  ): Promise<ProjectActivity> {
    return this.ordersService.projectActivity(
      projectSlug?.trim() ?? '',
      workSessionId?.trim() || null,
    );
  }

  @Get(':id')
  getById(@Param('id') id: string): Promise<Order> {
    return this.ordersService.getById(id);
  }

  @Get(':id/changes')
  changes(@Param('id') id: string): Promise<OrderChanges> {
    return this.ordersService.changes(id);
  }

  @Get(':id/changes/diff')
  changeDiff(
    @Param('id') id: string,
    @Query('path') filePath?: string,
  ): Promise<FileDiff> {
    return this.ordersService.changeDiff(id, filePath ?? '');
  }

  /** Após save na mesa: atualiza snapshot final da solicitação com o worktree. */
  @Post(':id/changes/refresh')
  refreshChanges(@Param('id') id: string): Promise<Order> {
    return this.ordersService.refreshChangesResultTree(id);
  }

  @Post()
  create(@Body() body: CreateOrderDto): Promise<Order> {
    return this.ordersService.create(body);
  }

  @Post(':id/confirm')
  confirm(
    @Param('id') id: string,
    @Body() body: ConfirmOrderDto = {},
  ): Promise<Order> {
    return this.ordersService.confirm(id, body);
  }

  @Post(':id/reject')
  reject(@Param('id') id: string): Promise<Order> {
    return this.ordersService.reject(id);
  }

  @Post(':id/answer-ask')
  answerAsk(
    @Param('id') id: string,
    @Body() body: AnswerAskDto,
  ): Promise<Order> {
    return this.ordersService.answerAsk(id, body);
  }

  @Post(':id/defer')
  defer(
    @Param('id') id: string,
    @Body() body: DeferOrderDto = {},
  ): Promise<Order> {
    return this.ordersService.defer(id, body);
  }

  /** Sub-agents read-only (research/review) acionados pelo agente em execução. */
  @Post(':id/sub-agents')
  subAgents(
    @Param('id') id: string,
    @Body() body: { requests?: SubAgentRequest[] },
  ): Promise<SubAgentResult[]> {
    if (!Array.isArray(body?.requests) || body.requests.length === 0) {
      throw new BadRequestException('requests deve ser uma lista não vazia');
    }
    return this.ordersService.runSubAgents(id, body.requests);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string): Promise<Order> {
    return this.ordersService.cancel(id);
  }

  @Post(':id/retry')
  retry(@Param('id') id: string): Promise<Order> {
    return this.ordersService.retry(id);
  }

  @Post(':id/undo')
  undo(@Param('id') id: string): Promise<Order> {
    return this.ordersService.undo(id);
  }
}
