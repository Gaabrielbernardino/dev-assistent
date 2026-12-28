import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    // Testes não devem abrir um `ollama serve` na máquina.
    env: { OLLAMA_AUTOSTART: '0' },
    root: './',
    include: ['**/*.e2e-spec.ts'],
  },
});
