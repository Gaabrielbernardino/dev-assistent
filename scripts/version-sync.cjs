'use strict';

/**
 * Sincroniza a versão do produto (root package.json) para apps do monorepo
 * e opcionalmente cria a tag git vX.Y.Z.
 *
 * Uso:
 *   node scripts/version-sync.cjs           # só sync
 *   node scripts/version-sync.cjs --tag    # sync + git tag (não faz push)
 *   node scripts/version-sync.cjs 0.2.0    # define versão e sync
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const rootPkgPath = path.join(ROOT, 'package.json');

const targets = [
  'apps/desktop/package.json',
  'apps/api/package.json',
];

const args = process.argv.slice(2);
const wantTag = args.includes('--tag');
const explicit = args.find((a) => /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(a));

// Argumento inválido (ex.: tag "v.0.0.10") não pode cair na versão antiga em silêncio.
const invalid = args.find((a) => a !== '--tag' && a !== explicit);
if (invalid !== undefined) {
  console.error(`[version-sync] Versão inválida: "${invalid}". Use X.Y.Z (tag vX.Y.Z).`);
  process.exit(1);
}

const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
if (explicit) {
  rootPkg.version = explicit;
  fs.writeFileSync(rootPkgPath, `${JSON.stringify(rootPkg, null, 2)}\n`);
}

const version = rootPkg.version;
if (!version || version === '0.0.0') {
  console.error('[version-sync] Defina version SemVer no package.json da raiz.');
  process.exit(1);
}

for (const rel of targets) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) continue;
  const pkg = JSON.parse(fs.readFileSync(full, 'utf8'));
  pkg.version = version;
  fs.writeFileSync(full, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`[version-sync] ${rel} → ${version}`);
}

console.log(`[version-sync] produto = ${version}`);

if (wantTag) {
  const tag = `v${version}`;
  try {
    execSync(`git rev-parse ${tag}`, { cwd: ROOT, stdio: 'ignore' });
    console.log(`[version-sync] tag ${tag} já existe — skip`);
  } catch {
    execSync(`git tag -a ${tag} -m "Release ${tag}"`, {
      cwd: ROOT,
      stdio: 'inherit',
    });
    console.log(`[version-sync] criada tag ${tag} (push manual: git push origin ${tag})`);
  }
}
