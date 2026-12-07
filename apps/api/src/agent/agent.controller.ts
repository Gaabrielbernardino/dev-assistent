import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { isAgentBackendId } from './backend.js';
import { listCursorModels } from './cursor-models.js';
import {
  listAgentBackendStatuses,
  resolveProviderApiKey,
} from './backends/cli-status.js';
import { providerConfigStore } from './backends/provider-config.store.js';
import {
  getAgentBackend,
  resolveAgentBackendId,
} from './backends/registry.js';

@Controller('agent')
export class AgentController {
  @Get('backends')
  async listBackends() {
    return listAgentBackendStatuses();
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
    if (providerId === 'stub') {
      throw new BadRequestException('Stub não precisa de configuração');
    }

    await providerConfigStore.patch(providerId, {
      binPath: body.binPath,
      apiKey: body.apiKey,
      clearApiKey: body.clearApiKey === true,
    });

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
    if (backend.id !== 'cursor') {
      return {
        provider: backend.id,
        models: [],
        source: 'none' as const,
      };
    }

    const apiKey = (await resolveProviderApiKey('cursor')) || null;
    const { models, source } = await listCursorModels(apiKey);
    return { provider: backend.id, models, source };
  }
}
