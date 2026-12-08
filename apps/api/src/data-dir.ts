import path from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/** Pasta de dados da mesa (orders, session, projects…). */
export function resolveDataDir(): string {
  const fromEnv = process.env.DEV_ASSISTENT_DATA_DIR?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.resolve(moduleDir, '../../data');
}
