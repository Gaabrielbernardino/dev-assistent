'use strict';

/**
 * Gera o binário do orquestrador com PyInstaller.
 * Requer: Python + pip install pyinstaller -r requirements.txt no venv do orch.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const ORCH = path.join(ROOT, 'apps', 'orchestrator');

function resolvePython() {
  const win = path.join(ORCH, '.venv', 'Scripts', 'python.exe');
  const unix = path.join(ORCH, '.venv', 'bin', 'python');
  if (process.platform === 'win32' && fs.existsSync(win)) return win;
  if (fs.existsSync(unix)) return unix;
  return process.platform === 'win32' ? 'python' : 'python3';
}

const python = resolvePython();
console.log(`[orch] python = ${python}`);

const ensure = spawnSync(
  python,
  ['-m', 'pip', 'install', '-q', 'pyinstaller', '-r', 'requirements.txt'],
  { cwd: ORCH, stdio: 'inherit', shell: false },
);
if (ensure.status !== 0) {
  console.error('[orch] falha ao instalar deps / pyinstaller');
  process.exit(ensure.status || 1);
}

const build = spawnSync(
  python,
  ['-m', 'PyInstaller', '--noconfirm', 'orchestrator.spec'],
  { cwd: ORCH, stdio: 'inherit', shell: false },
);
if (build.status !== 0) {
  console.error('[orch] PyInstaller falhou');
  process.exit(build.status || 1);
}

const exe = path.join(
  ORCH,
  'dist',
  process.platform === 'win32' ? 'orchestrator.exe' : 'orchestrator',
);
if (!fs.existsSync(exe)) {
  console.error(`[orch] binário não encontrado: ${exe}`);
  process.exit(1);
}
console.log(`[orch] OK ${exe}`);
