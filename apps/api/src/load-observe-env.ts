import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Carrega `apps/api/.env`, onde `npx @nestjs/observe link` grava o par de chaves.
 * Roda como efeito de import e deve ser o primeiro de `main.ts`: em ESM os imports
 * são avaliados antes do corpo do módulo, e o AppModule lê as chaves ao ser avaliado.
 * Não sobrescreve variáveis já definidas no ambiente.
 */
const envPath = path.resolve(import.meta.dirname, '../.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);
