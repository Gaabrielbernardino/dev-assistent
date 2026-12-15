'use strict';

/**
 * Prepara apps/desktop/resources para electron-builder:
 *   resources/desk/          → UI estática
 *   resources/api/           → dist Nest + deps de produção
 *   resources/orchestrator/  → binário PyInstaller (se existir)
 *
 * Pré-requisitos: npm run build -w apps/api && npm run build:ui -w apps/desktop
 * Orquestrador: npm run build:orchestrator (opcional em dev; obrigatório no release)
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'apps', 'desktop', 'resources');
const deskDist = path.join(ROOT, 'apps', 'desktop', 'desk', 'dist');
const apiDist = path.join(ROOT, 'apps', 'api', 'dist');
const apiPkg = path.join(ROOT, 'apps', 'api', 'package.json');

function rmrf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

function mustExist(p, hint) {
  if (!fs.existsSync(p)) {
    throw new Error(`Missing ${p}. ${hint}`);
  }
}

mustExist(deskDist, 'Run: npm run build:ui -w apps/desktop');
mustExist(apiDist, 'Run: npm run build -w apps/api');
mustExist(apiPkg, 'apps/api/package.json required');

rmrf(OUT);
fs.mkdirSync(OUT, { recursive: true });

console.log('[prepare] desk → resources/desk');
copyDir(deskDist, path.join(OUT, 'desk'));

console.log('[prepare] api dist → resources/api');
const apiOut = path.join(OUT, 'api');
fs.mkdirSync(apiOut, { recursive: true });
copyDir(apiDist, path.join(apiOut, 'dist'));

const apiMeta = JSON.parse(fs.readFileSync(apiPkg, 'utf8'));
const slimPkg = {
  name: 'api-runtime',
  version: apiMeta.version || '0.1.0',
  private: true,
  type: 'module',
  dependencies: apiMeta.dependencies || {},
};
fs.writeFileSync(
  path.join(apiOut, 'package.json'),
  `${JSON.stringify(slimPkg, null, 2)}\n`,
);

console.log('[prepare] npm install --omit=dev (api runtime)');
execSync('npm install --omit=dev --no-fund --no-audit', {
  cwd: apiOut,
  stdio: 'inherit',
  env: { ...process.env, npm_config_workspace: undefined },
});

const orchDir = path.join(OUT, 'orchestrator');
fs.mkdirSync(orchDir, { recursive: true });
const orchWin = path.join(
  ROOT,
  'apps',
  'orchestrator',
  'dist',
  'orchestrator.exe',
);
const orchUnix = path.join(ROOT, 'apps', 'orchestrator', 'dist', 'orchestrator');
const orchBin = fs.existsSync(orchWin)
  ? orchWin
  : fs.existsSync(orchUnix)
    ? orchUnix
    : null;

if (orchBin) {
  const destName = path.basename(orchBin);
  const destPath = path.join(orchDir, destName);
  fs.copyFileSync(orchBin, destPath);
  if (process.platform !== 'win32') {
    fs.chmodSync(destPath, 0o755);
  }
  console.log(`[prepare] orchestrator → resources/orchestrator/${destName}`);
} else {
  console.warn(
    '[prepare] WARN: orchestrator binário ausente. Rode npm run build:orchestrator antes do release.',
  );
  fs.writeFileSync(
    path.join(orchDir, 'README.txt'),
    'Binário do orquestrador ausente. Em packaged mode o desktop exige orchestrator(.exe).\n',
  );
}

console.log(`[prepare] OK → ${OUT}`);
