'use strict';

/**
 * Garante o binário do Electron (npm install-scripts às vezes bloqueia o postinstall).
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const electronRoot = path.resolve(__dirname, '..', '..', 'node_modules', 'electron');
const exe = path.join(
  electronRoot,
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron',
);

if (fs.existsSync(exe)) {
  process.exit(0);
}

const installJs = path.join(electronRoot, 'install.js');
if (!fs.existsSync(installJs)) {
  console.error('[desktop] electron package missing — run npm install');
  process.exit(1);
}

const result = spawnSync(process.execPath, [installJs], {
  cwd: electronRoot,
  stdio: 'inherit',
  env: { ...process.env, force_no_cache: 'true' },
});
process.exit(result.status ?? 1);
