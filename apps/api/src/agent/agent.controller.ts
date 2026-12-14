import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Optional,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { isAgentBackendId, type AgentBackendId } from './backend.js';
import {
  CAPABILITY_PREFERENCE,
  routeCapability,
  type RoutingDecision,
} from './capability-routing.js';
import {
  invalidateCliAuthCache,
  listAgentBackendStatuses,
  resolveProviderApiKey,
} from './backends/cli-status.js';
import { listReadyBackendIds } from './ready-backends.js';
import type { Capability } from '../build/build.types.js';
import {
  cancelDeskCliLogin,
  getDeskLoginStatus,
  isCliLoginTarget,
  startDeskCliLogin,
  submitDeskCliLoginCode,
} from './backends/desk-cli-login.js';
import {
  ProviderConfigStore,
  providerConfigStore,
} from './backends/provider-config.store.js';
import {
  getAgentBackend,
  resolveAgentBackendId,
} from './backends/registry.js';
import { listAccountUsage } from './account-usage.js';
import { listProviderModels } from './provider-models.js';

@Controller('agent')
export class AgentController {
  constructor(
    @Optional()
    private readonly providerConfig: ProviderConfigStore = providerConfigStore,
  ) {}

  @Get('backends')
  async listBackends() {
    return listAgentBackendStatuses();
  }

  @Post('backends/:id/login')
  async startLogin(@Param('id') id: string) {
    const providerId = id.trim().toLowerCase();
    if (!isCliLoginTarget(providerId)) {
      throw new BadRequestException(
        'Este agente não tem login CLI direto (use Configurar / API key).',
      );
    }
    const status = await startDeskCliLogin(providerId);
    return { ok: status.phase !== 'failed', login: status };
  }

  @Get('backends/:id/login')
  getLogin(@Param('id') id: string) {
    const providerId = id.trim().toLowerCase();
    if (!isCliLoginTarget(providerId)) {
      throw new BadRequestException('Provider sem login CLI');
    }
    return { login: getDeskLoginStatus(providerId) };
  }

  @Delete('backends/:id/login')
  cancelLogin(@Param('id') id: string) {
    const providerId = id.trim().toLowerCase();
    if (!isCliLoginTarget(providerId)) {
      throw new BadRequestException('Provider sem login CLI');
    }
    return { ok: true, login: cancelDeskCliLogin(providerId) };
  }

  @Post('backends/:id/login/code')
  submitLoginCode(
    @Param('id') id: string,
    @Body() body: { code?: string } = {},
  ) {
    const providerId = id.trim().toLowerCase();
    if (!isCliLoginTarget(providerId)) {
      throw new BadRequestException('Provider sem login CLI');
    }
    try {
      const login = submitDeskCliLoginCode(providerId, body.code ?? '');
      return { ok: true, login };
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Falha ao enviar código',
      );
    }
  }

  @Get('usage')
  async listUsage() {
    return listAccountUsage();
  }

  /**
   * Diagnóstico do roteador: não executa nada.
   * Query: capability=code&orderPin=codex&sessionPin=&projectPin=
   */
  @Get('route')
  async route(
    @Query('capability') capabilityRaw?: string,
    @Query('orderPin') orderPin?: string,
    @Query('sessionPin') sessionPin?: string,
    @Query('projectPin') projectPin?: string,
  ): Promise<RoutingDecision & { preference: AgentBackendId[] | null }> {
    const capability = (capabilityRaw?.trim() || 'code') as Capability;
    const known: Capability[] = [
      'code',
      'review',
      'tests',
      'ui',
      'docs',
      'research',
      'git',
    ];
    if (!known.includes(capability)) {
      throw new BadRequestException(
        `capability inválida: ${capabilityRaw}. Use: ${known.join(', ')}`,
      );
    }
    const pin = (value?: string): AgentBackendId | null => {
      const id = value?.trim();
      if (!id) return null;
      if (!isAgentBackendId(id)) {
        throw new BadRequestException(`provider inválido: ${id}`);
      }
      return id;
    };
    const ready = await listReadyBackendIds();
    const decision = routeCapability({
      capability,
      ready,
      pins: {
        order: pin(orderPin),
        session: pin(sessionPin),
        project: pin(projectPin),
      },
    });
    return {
      ...decision,
      preference:
        capability === 'git' ? null : [...CAPABILITY_PREFERENCE[capability]],
    };
  }

  @Put('backends/:id/config')
  async updateConfig(
    @Param('id') id: string,
    @Body()
    body: {
      binPath?: string | null;
      apiKey?: string | null;
      clearApiKey?: boolean;
    } = {},
  ) {
    const providerId = id.trim().toLowerCase();
    if (!isAgentBackendId(providerId)) {
      throw new BadRequestException('Provider inválido');
    }
    await this.providerConfig.patch(providerId, {
      binPath: body.binPath,
      apiKey: body.apiKey,
      clearApiKey: body.clearApiKey === true,
    });
    invalidateCliAuthCache(providerId);

    // Cursor também lê env; se salvou key na mesa, espelha no process.env desta API.
    if (providerId === 'cursor') {
      const key = await resolveProviderApiKey('cursor');
      if (key) process.env.CURSOR_API_KEY = key;
      else if (body.clearApiKey) delete process.env.CURSOR_API_KEY;
    }

    const statuses = await listAgentBackendStatuses();
    const backend = statuses.backends.find((item) => item.id === providerId);
    return { ok: true, backend, default: statuses.default };
  }

  @Get('models')
  async listModels(@Query('provider') provider?: string) {
    const backend = getAgentBackend(provider ?? resolveAgentBackendId(null));
    if (backend.id === 'cursor') {
      const key = await resolveProviderApiKey('cursor');
      if (key) process.env.CURSOR_API_KEY = key;
    }
    return listProviderModels(backend.id);
  }
}
