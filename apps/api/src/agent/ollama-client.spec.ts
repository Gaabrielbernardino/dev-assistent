import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OLLAMA_NUM_CTX,
  ollamaBaseUrl,
  parseOllamaTags,
  resolveOllamaNumCtx,
} from './ollama-client.js';

describe('ollama-client', () => {
  it('normaliza OLLAMA_HOST', () => {
    expect(ollamaBaseUrl('')).toBe('http://127.0.0.1:11434');
    expect(ollamaBaseUrl('0.0.0.0')).toBe('http://127.0.0.1:11434');
    expect(ollamaBaseUrl('localhost:9000')).toBe('http://localhost:9000');
    expect(ollamaBaseUrl('https://ia.local/')).toBe('https://ia.local');
  });

  it('lista só modelos locais com ferramentas e contexto suficiente', () => {
    const models = parseOllamaTags({
      models: [
        {
          name: 'gemma4:12b',
          capabilities: ['completion', 'tools'],
          details: { parameter_size: '11.9B', context_length: 262144 },
        },
        { name: 'antigo:latest' },
        { name: 'embed:latest', capabilities: ['embedding'] },
        {
          name: 'curto:latest',
          capabilities: ['tools'],
          details: { context_length: 8192 },
        },
        { name: 'nuvem:cloud', remote_host: 'https://ollama.com' },
        { name: 'dev-assistant/gemma4:12b-ctx32768' },
      ],
    });
    expect(models).toEqual([
      { id: 'gemma4:12b', displayName: 'gemma4:12b (11.9B)' },
      { id: 'antigo:latest', displayName: 'antigo:latest' },
    ]);
    expect(parseOllamaTags(null)).toEqual([]);
  });

  it('ignora contexto abaixo do mínimo', () => {
    expect(resolveOllamaNumCtx('4096')).toBe(DEFAULT_OLLAMA_NUM_CTX);
    expect(resolveOllamaNumCtx('65536')).toBe(65536);
  });
});
