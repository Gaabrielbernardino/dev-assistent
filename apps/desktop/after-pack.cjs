'use strict';

// electron-builder omite node_modules em extraResources; copia apos o pack.
const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(context) {
  const src = path.join(__dirname, 'resources', 'api', 'node_modules');
  // macOS: Contents/Resources; Windows/Linux: resources/
  const resourcesName =
    context.electronPlatformName === 'darwin' ? 'Resources' : 'resources';
  const dest = path.join(
    context.appOutDir,
    resourcesName,
    'api',
    'node_modules',
  );
  if (!fs.existsSync(src)) {
    throw new Error(`[afterPack] missing API node_modules at ${src}`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
  const expressOk = fs.existsSync(path.join(dest, 'express'));
  console.log(
    `[afterPack] api node_modules -> ${dest} (express=${expressOk})`,
  );
  if (!expressOk) {
    throw new Error('[afterPack] express not found after copy');
  }

  // Binário do orch precisa de +x no macOS/Linux (copyFile às vezes perde o bit).
  if (context.electronPlatformName === 'darwin' || context.electronPlatformName === 'linux') {
    const orchBin = path.join(
      context.appOutDir,
      resourcesName,
      'orchestrator',
      'orchestrator',
    );
    if (fs.existsSync(orchBin)) {
      fs.chmodSync(orchBin, 0o755);
      console.log(`[afterPack] chmod +x ${orchBin}`);
    }
  }
};
