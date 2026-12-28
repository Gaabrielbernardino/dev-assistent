import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    // Testes não devem abrir um `ollama serve` na máquina.
    env: { OLLAMA_AUTOSTART: '0' },
    root: './',
    include: ['**/*.spec.ts'],
  },
});
