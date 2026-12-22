'use strict';

const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require('electron');
const { exec, spawn } = require('node:child_process');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const fs = require('node:fs');

// Para testar o popup de atualização sem afetar usuários: defina
// DEV_ASSISTANT_RELEASES_REPO="dono/repo-de-teste" ao iniciar o app.
const RELEASES_REPO =
  process.env.DEV_ASSISTANT_RELEASES_REPO || 'Gaabrielbernardino/dev-assistent';
const GITHUB_RELEASES_API = `https://api.github.com/repos/${RELEASES_REPO}/releases?per_page=10`;

function normalizeProductVersion(raw) {
  return String(raw || '')
    .trim()
    .replace(/^v/i, '');
}

function isProductVersionNewer(remote, local) {
  const a = normalizeProductVersion(remote)
    .split('-')[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  const b = normalizeProductVersion(local)
    .split('-')[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left > right) return true;
    if (left < right) return false;
  }
  return false;
}

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Dev-Assistant-Desktop',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          if ((res.statusCode || 0) >= 400) {
            reject(new Error(`GitHub HTTP ${res.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(raw));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on('error', reject);
    req.setTimeout(15_000, () => {
      req.destroy(new Error('timeout ao consultar releases'));
    });
  });
}

function pickReleaseAsset(release, platform, arch) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const byName = (predicate) =>
    assets.find((asset) => predicate(String(asset.name || '')));

  if (platform === 'win32') {
    return (
      byName(
        (name) => /Setup/i.test(name) && name.toLowerCase().endsWith('.exe'),
      ) || null
    );
  }

  if (platform === 'darwin') {
    const archToken = arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
    return (
      byName(
        (name) =>
          name.toLowerCase().includes(archToken) &&
          name.toLowerCase().endsWith('.dmg'),
      ) ||
      byName((name) => name.toLowerCase().endsWith('.dmg')) ||
      null
    );
  }

  return null;
}

function isAllowedUpdateDownloadUrl(urlString) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (host === 'github.com') {
    return (
      parsed.pathname.startsWith(
        '/Gaabrielbernardino/dev-assistent/releases/download/',
      ) ||
      parsed.pathname.startsWith('/Gaabrielbernardino/dev-assistent/releases/')
    );
  }
  // Redirects do GitHub Releases.
  return (
    host === 'objects.githubusercontent.com' ||
    host === 'release-assets.githubusercontent.com' ||
    host.endsWith('.githubusercontent.com')
  );
}

/**
 * @param {string} url
 * @param {string} destPath
 * @param {(progress: { phase: string, percent: number | null, transferred: number, total: number }) => void} [onProgress]
 */
function downloadUpdateFile(url, destPath, onProgress) {
  return new Promise((resolve, reject) => {
    let redirects = 0;

    const get = (currentUrl) => {
      if (!isAllowedUpdateDownloadUrl(currentUrl)) {
        reject(new Error('URL de download não permitida'));
        return;
      }

      const req = https.get(
        currentUrl,
        {
          headers: {
            Accept: 'application/octet-stream',
            'User-Agent': 'Dev-Assistant-Desktop',
          },
        },
        (res) => {
          if (
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            res.headers.location
          ) {
            redirects += 1;
            if (redirects > 8) {
              reject(new Error('Muitos redirects no download'));
              return;
            }
            const next = new URL(res.headers.location, currentUrl).toString();
            res.resume();
            get(next);
            return;
          }

          if ((res.statusCode || 0) >= 400) {
            res.resume();
            reject(new Error(`Download HTTP ${res.statusCode}`));
            return;
          }

          const total = Number(res.headers['content-length'] || 0);
          let transferred = 0;
          const file = fs.createWriteStream(destPath);

          res.on('data', (chunk) => {
            transferred += chunk.length;
            if (onProgress) {
              onProgress({
                phase: 'downloading',
                transferred,
                total,
                percent:
                  total > 0
                    ? Math.min(100, Math.round((transferred / total) * 100))
                    : null,
              });
            }
          });

          res.pipe(file);
          file.on('finish', () => {
            file.close((closeErr) => {
              if (closeErr) {
                reject(closeErr);
                return;
              }
              resolve(destPath);
            });
          });
          file.on('error', (err) => {
            try {
              fs.unlinkSync(destPath);
            } catch {
              /* ignore */
            }
            reject(err);
          });
        },
      );

      req.on('error', reject);
      req.setTimeout(120_000, () => {
        req.destroy(new Error('timeout no download da atualização'));
      });
    };

    get(url);
  });
}

/** @type {boolean} */
let updateInstallInFlight = false;

function broadcastUpdateProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desk:update-progress', payload);
  }
}

/** Caminho do bundle `Something.app` em builds packaged. */
function resolveMacAppBundlePath() {
  return path.resolve(process.execPath, '..', '..', '..');
}

/**
 * Agenda substituição do .app depois que este processo sair.
 * Fluxo: hdiutil attach → ditto → detach → open.
 */
function scheduleMacAppReplaceFromDmg(dmgPath) {
  const appBundle = resolveMacAppBundlePath();
  if (!appBundle.toLowerCase().endsWith('.app')) {
    throw new Error('Não foi possível localizar o bundle .app instalado');
  }

  const mountPoint = path.join(
    app.getPath('temp'),
    `dev-assistant-upd-mnt-${process.pid}`,
  );
  const scriptPath = path.join(
    app.getPath('temp'),
    `dev-assistant-upd-${process.pid}.sh`,
  );
  const pid = process.pid;

  const script = `#!/bin/bash
set -euo pipefail
DMG=${JSON.stringify(dmgPath)}
MOUNT=${JSON.stringify(mountPoint)}
DEST=${JSON.stringify(appBundle)}
PID=${JSON.stringify(String(pid))}

for i in $(seq 1 90); do
  if ! kill -0 "$PID" 2>/dev/null; then
    break
  fi
  sleep 1
done

mkdir -p "$MOUNT"
hdiutil attach -nobrowse -readonly -mountpoint "$MOUNT" "$DMG"
SRC="$(find "$MOUNT" -maxdepth 3 -name "*.app" -type d | head -n 1 || true)"
if [ -z "$SRC" ]; then
  hdiutil detach "$MOUNT" -force >/dev/null 2>&1 || true
  echo "App não encontrado no DMG" >&2
  exit 1
fi

rm -rf "$DEST"
ditto "$SRC" "$DEST"
xattr -cr "$DEST" >/dev/null 2>&1 || true
hdiutil detach "$MOUNT" -force >/dev/null 2>&1 || true
rmdir "$MOUNT" >/dev/null 2>&1 || true
open "$DEST"
rm -f "$DMG"
rm -f "$0"
`;

  fs.writeFileSync(scriptPath, script, { encoding: 'utf8', mode: 0o755 });
  const child = spawn('/bin/bash', [scriptPath], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}

async function downloadAndInstallUpdate(offer) {
  if (updateInstallInFlight) {
    throw new Error('Atualização já em andamento');
  }
  if (!offer || typeof offer !== 'object') {
    throw new Error('Oferta de atualização inválida');
  }

  const downloadUrl = String(offer.downloadUrl || '');
  const latestVersion = normalizeProductVersion(offer.latestVersion || '');
  if (!downloadUrl || !latestVersion) {
    throw new Error('Dados da atualização incompletos');
  }
  if (!isAllowedUpdateDownloadUrl(downloadUrl)) {
    throw new Error('URL de download não permitida');
  }

  const lower = downloadUrl.toLowerCase();
  const isWin = process.platform === 'win32';
  const isMac = process.platform === 'darwin';
  if (isWin && !lower.includes('.exe')) {
    throw new Error('Instalador Windows (.exe) não encontrado na release');
  }
  if (isMac && !lower.includes('.dmg')) {
    throw new Error('Instalador macOS (.dmg) não encontrado na release');
  }
  if (!isWin && !isMac) {
    throw new Error('Atualização in-app não suportada nesta plataforma');
  }

  updateInstallInFlight = true;
  const updatesDir = path.join(app.getPath('userData'), 'updates');
  fs.mkdirSync(updatesDir, { recursive: true });

  const assetName =
    String(offer.assetName || '').trim() ||
    (isWin
      ? `Dev-Assistant-Setup-${latestVersion}.exe`
      : `Dev-Assistant-${latestVersion}.dmg`);
  const safeName = path.basename(assetName).replace(/[^\w.\-]+/g, '_');
  const destPath = path.join(updatesDir, safeName);

  try {
    broadcastUpdateProgress({
      phase: 'downloading',
      percent: 0,
      transferred: 0,
      total: 0,
    });

    await downloadUpdateFile(downloadUrl, destPath, (progress) => {
      broadcastUpdateProgress(progress);
    });

    broadcastUpdateProgress({
      phase: 'installing',
      percent: 100,
      transferred: 0,
      total: 0,
    });

    if (isWin) {
      // Sem /S de propósito: a instalação leva minutos e, silenciosa, o app
      // some sem aviso e não reabre (parece desinstalado). `--updated` pula as
      // perguntas do assistente, mantém os atalhos e mostra só o progresso.
      // Não usar windowsHide: esconderia a janela do instalador.
      const child = spawn(destPath, ['--updated'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      setTimeout(() => {
        app.quit();
      }, 400);
      return { ok: true, mode: 'nsis-wizard', path: destPath };
    }

    // macOS: após o app fechar, monta o DMG, substitui o .app e reabre.
    if (!IS_PACKAGED) {
      throw new Error(
        'Atualização in-app no Mac só funciona no app instalado (packaged).',
      );
    }
    const appBundle = resolveMacAppBundlePath();
    try {
      fs.accessSync(path.dirname(appBundle), fs.constants.W_OK);
    } catch {
      // Sem permissão de escrita (ex.: /Applications sem admin): abre o DMG.
      const openErr = await shell.openPath(destPath);
      if (openErr) throw new Error(openErr);
      return { ok: true, mode: 'open-dmg-fallback', path: destPath };
    }
    scheduleMacAppReplaceFromDmg(destPath);
    setTimeout(() => {
      app.quit();
    }, 500);
    return { ok: true, mode: 'replace-app-dmg', path: destPath };
  } catch (error) {
    try {
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    } catch {
      /* ignore */
    }
    broadcastUpdateProgress({
      phase: 'error',
      percent: null,
      transferred: 0,
      total: 0,
      message: error?.message || String(error),
    });
    throw error;
  } finally {
    updateInstallInFlight = false;
  }
}

function shortenReleaseNotes(body) {
  if (!body || !String(body).trim()) return null;
  const cleaned = String(body)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^#{1,6}\s/.test(line))
    .slice(0, 4)
    .join(' ');
  if (!cleaned) return null;
  return cleaned.length > 220 ? `${cleaned.slice(0, 217)}…` : cleaned;
}

async function checkForAppUpdate() {
  const currentVersion = normalizeProductVersion(app.getVersion());
  const releases = await httpsGetJson(GITHUB_RELEASES_API);
  if (!Array.isArray(releases)) {
    throw new Error('Resposta inválida das releases');
  }

  const latest = releases.find(
    (release) => release && !release.draft && release.tag_name,
  );
  if (!latest) {
    return {
      updateAvailable: false,
      currentVersion,
      latestVersion: currentVersion,
      offer: null,
    };
  }

  const latestVersion = normalizeProductVersion(latest.tag_name);
  if (!isProductVersionNewer(latestVersion, currentVersion)) {
    return {
      updateAvailable: false,
      currentVersion,
      latestVersion,
      offer: null,
    };
  }

  const asset = pickReleaseAsset(latest, process.platform, process.arch);
  if (!asset?.browser_download_url) {
    return {
      updateAvailable: true,
      currentVersion,
      latestVersion,
      offer: {
        currentVersion,
        latestVersion,
        releaseName:
          (latest.name && String(latest.name).trim()) || `v${latestVersion}`,
        releaseUrl: latest.html_url,
        downloadUrl: latest.html_url,
        assetName: null,
        prerelease: Boolean(latest.prerelease),
        notes: shortenReleaseNotes(latest.body),
      },
    };
  }

  return {
    updateAvailable: true,
    currentVersion,
    latestVersion,
    offer: {
      currentVersion,
      latestVersion,
      releaseName:
        (latest.name && String(latest.name).trim()) || `v${latestVersion}`,
      releaseUrl: latest.html_url,
      downloadUrl: asset.browser_download_url,
      assetName: asset.name || null,
      prerelease: Boolean(latest.prerelease),
      notes: shortenReleaseNotes(latest.body),
    },
  };
}

// Evita segunda instância “fantasma” (porta ocupada → timeout → app fecha).
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

const IS_PACKAGED = app.isPackaged;
/** Monorepo root (dev) ou process.resourcesPath (packaged extraResources). */
const ROOT = IS_PACKAGED
  ? process.resourcesPath
  : path.resolve(__dirname, '..', '..');
const API_PORT = Number(process.env.API_PORT || process.env.PORT || 3001);
const DESK_PORT = Number(process.env.DESK_PORT || 5173);
const ORCH_PORT = Number(process.env.ORCHESTRATOR_PORT || 8000);

/** @type {string | null} */
let logFilePath = null;

function appendLogFile(line) {
  if (!logFilePath) return;
  try {
    fs.appendFileSync(logFilePath, `${line}\n`, 'utf8');
  } catch {
    /* ignore disk errors */
  }
}

function resolveDeskIndex() {
  if (IS_PACKAGED) {
    return path.join(ROOT, 'desk', 'index.html');
  }
  return path.join(__dirname, 'desk', 'dist', 'index.html');
}

const DESK_DIST = resolveDeskIndex();
const USE_DESK_DIST =
  IS_PACKAGED ||
  process.env.DESKTOP_USE_DIST === '1' ||
  (process.env.NODE_ENV === 'production' && fs.existsSync(DESK_DIST));
const START_URL =
  process.env.DESKTOP_START_URL ||
  (USE_DESK_DIST ? null : `http://127.0.0.1:${DESK_PORT}`);
const SKIP_SPAWN = process.env.DESKTOP_SKIP_SPAWN === '1';
const HEALTH_TIMEOUT_MS = Number(process.env.DESKTOP_HEALTH_TIMEOUT_MS || 90_000);

/** @type {import('node:child_process').ChildProcess[]} */
const children = [];
let quitting = false;

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {BrowserWindow | null} */
let confirmWindow = null;
/** @type {{ payload: any, resolve: (value: any) => void } | null} */
let pendingConfirm = null;

function clearMainFlash() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.flashFrame(false);
  }
}

function settleConfirm(result) {
  const pending = pendingConfirm;
  pendingConfirm = null;
  clearMainFlash();
  // Resolve primeiro — a mesa pode chamar a API enquanto o popup fecha.
  if (pending) pending.resolve(result ?? null);
  const win = confirmWindow;
  confirmWindow = null;
  if (win && !win.isDestroyed()) {
    win.removeAllListeners('closed');
    win.close();
  }
}

function openConfirmPopup(payload) {
  if (confirmWindow && !confirmWindow.isDestroyed()) {
    try {
      confirmWindow.show();
      confirmWindow.moveTop();
      confirmWindow.focus();
    } catch (error) {
      log('confirm', error?.message || String(error));
    }
    return;
  }

  const display = screen.getPrimaryDisplay();
  const work = display.workArea;
  const width = 380;
  // Layout resumido: título + chips + ações (sem linhas repetidas).
  let height = 210;
  if (payload?.requireCommitMessage) height += 88;
  if (payload?.effectSummary) height += payload?.limitsSummary ? 62 : 46;
  if (Array.isArray(payload?.alternatives) && payload.alternatives.length) {
    height += 52;
  }
  if (!payload?.projectSlug && !payload?.selectedSlug) height += 28;
  height = Math.min(Math.max(height, 200), Math.round(work.height * 0.55));
  const x = Math.round(work.x + work.width - width - 24);
  const y = Math.round(work.y + 24);
  const htmlPath = path.join(__dirname, 'confirm-popup.html');

  log('confirm', `opening popup payload=${Boolean(payload)} file=${htmlPath}`);

  confirmWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    frame: false,
    show: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    focusable: true,
    backgroundColor: '#161719',
    title: 'Confirmação — Dev Assistant',
    webPreferences: {
      preload: path.join(__dirname, 'confirm-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  try {
    confirmWindow.setAlwaysOnTop(true, 'screen-saver');
    confirmWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    confirmWindow.moveTop();
    confirmWindow.focus();
  } catch (error) {
    log('confirm', `topmost failed: ${error?.message || error}`);
  }

  confirmWindow.webContents.on('did-fail-load', (_e, code, desc) => {
    log('confirm', `did-fail-load code=${code} desc=${desc}`);
  });

  confirmWindow.on('closed', () => {
    confirmWindow = null;
    if (pendingConfirm) {
      const pending = pendingConfirm;
      pendingConfirm = null;
      clearMainFlash();
      pending.resolve(null);
    }
  });

  void confirmWindow.loadFile(htmlPath).catch((error) => {
    log('confirm', `loadFile failed: ${error?.message || error}`);
    settleConfirm(null);
  });
}

function log(scope, message) {
  const line = String(message).replace(/\r?\n$/, '');
  if (!line) return;
  const stamped = `[desktop:${scope}] ${line}`;
  console.log(stamped);
  appendLogFile(stamped);
}

function resolvePython() {
  const win = path.join(ROOT, 'apps', 'orchestrator', '.venv', 'Scripts', 'python.exe');
  const unix = path.join(ROOT, 'apps', 'orchestrator', '.venv', 'bin', 'python');
  if (process.platform === 'win32' && fs.existsSync(win)) return win;
  if (fs.existsSync(unix)) return unix;
  return process.platform === 'win32' ? 'python' : 'python3';
}

function resolveApiLayout() {
  if (IS_PACKAGED) {
    const apiRoot = path.join(ROOT, 'api');
    return {
      entry: path.join(apiRoot, 'dist', 'main.js'),
      cwd: apiRoot,
    };
  }
  return {
    entry: path.join(ROOT, 'apps', 'api', 'dist', 'main.js'),
    cwd: path.join(ROOT, 'apps', 'api'),
  };
}

function resolveOrchestratorLaunch() {
  if (IS_PACKAGED) {
    const binName =
      process.platform === 'win32' ? 'orchestrator.exe' : 'orchestrator';
    const bin = path.join(ROOT, 'orchestrator', binName);
    return { mode: 'binary', command: bin, args: [], cwd: path.dirname(bin) };
  }
  return {
    mode: 'python',
    command: resolvePython(),
    args: [
      '-m',
      'uvicorn',
      'app.main:app',
      '--host',
      '127.0.0.1',
      '--port',
      String(ORCH_PORT),
      // Dev: recarrega interpreter.py sem reiniciar o Electron.
      '--reload',
      '--reload-dir',
      path.join(ROOT, 'apps', 'orchestrator', 'app'),
    ],
    cwd: path.join(ROOT, 'apps', 'orchestrator'),
  };
}

function spawnManaged(label, command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd || ROOT,
    env: { ...process.env, ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: Boolean(options.shell),
    windowsHide: true,
  });
  children.push(child);
  child.stdout?.on('data', (buf) => log(label, buf.toString('utf8')));
  child.stderr?.on('data', (buf) => log(label, buf.toString('utf8')));
  child.on('exit', (code, signal) => {
    log(label, `exited code=${code} signal=${signal}`);
  });
  return child;
}

function killTree(child) {
  if (!child?.pid || child.killed) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
    }
  } catch (error) {
    log('lifecycle', `kill failed pid=${child.pid}: ${error.message}`);
  }
}

function stopChildren() {
  for (const child of [...children].reverse()) {
    killTree(child);
  }
  children.length = 0;
}

function probeHttp(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(Boolean(res.statusCode && res.statusCode < 500));
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
  });
}

/**
 * Distinguishes our API from a foreign server squatting on the port
 * (e.g. another dev server on :3001 answering HTML — common on macOS).
 * Returns 'api' | 'foreign' | 'none'.
 */
function probeApiIdentity(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (raw.length < 4096) raw += chunk;
      });
      res.on('end', () => {
        try {
          const body = JSON.parse(raw);
          resolve(body && body.service === 'api' ? 'api' : 'foreign');
        } catch {
          resolve('foreign');
        }
      });
      res.on('error', () => resolve('foreign'));
    });
    req.on('error', () => resolve('none'));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve('none');
    });
  });
}

/** Best-effort: free a TCP listen port before respawning (Windows + Unix). */
function killProcessOnPort(port) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      exec(
        `powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"`,
        { windowsHide: true, timeout: 8000 },
        () => setTimeout(resolve, 400),
      );
      return;
    }
    // macOS rarely ships `fuser`; `lsof` is the reliable listener lookup.
    const unixKill =
      process.platform === 'darwin'
        ? `sh -c 'pids=$(lsof -tiTCP:${port} -sTCP:LISTEN 2>/dev/null); [ -n "$pids" ] && kill -9 $pids 2>/dev/null; true'`
        : `sh -c 'fuser -k ${port}/tcp 2>/dev/null || { pids=$(lsof -tiTCP:${port} -sTCP:LISTEN 2>/dev/null); [ -n "$pids" ] && kill -9 $pids 2>/dev/null; }; true'`;
    exec(unixKill, { timeout: 5000 }, () => setTimeout(resolve, 400));
  });
}

function waitForHttp(url, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    let inFlight = false;
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(undefined);
    };
    const attempt = () => {
      if (settled || inFlight) return;
      if (Date.now() - started > timeoutMs) {
        done(new Error(`Timeout waiting for ${url}`));
        return;
      }
      inFlight = true;
      const req = http.get(url, (res) => {
        res.resume();
        inFlight = false;
        if (res.statusCode && res.statusCode < 500) {
          done(undefined);
          return;
        }
        setTimeout(attempt, 800);
      });
      req.on('error', () => {
        inFlight = false;
        setTimeout(attempt, 800);
      });
      req.setTimeout(3000, () => {
        req.destroy();
      });
    };
    attempt();
  });
}

/**
 * Waits until :port is our Nest API (JSON /health with service=api).
 * Rejects if a foreign HTML/dev server keeps answering — that used to slip
 * through waitForHttp and surface as "Unexpected token '<' ... DOCTYPE".
 */
function waitForApi(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    let inFlight = false;
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(undefined);
    };
    const attempt = async () => {
      if (settled || inFlight) return;
      if (Date.now() - started > timeoutMs) {
        done(
          new Error(
            `Timeout waiting for API on :${port}. Confirme que nada mais usa essa porta (outro Vite/Next etc.).`,
          ),
        );
        return;
      }
      inFlight = true;
      try {
        const identity = await probeApiIdentity(port, 3000);
        inFlight = false;
        if (identity === 'api') {
          done(undefined);
          return;
        }
        if (identity === 'foreign') {
          done(
            new Error(
              `A porta ${port} respondeu HTML/JSON que não é a API do Dev Assistant. Feche o outro programa nessa porta ou use API_PORT=<porta> e abra o app de novo.`,
            ),
          );
          return;
        }
        setTimeout(attempt, 800);
      } catch {
        inFlight = false;
        setTimeout(attempt, 800);
      }
    };
    void attempt();
  });
}

async function startServices() {
  if (SKIP_SPAWN) {
    log('lifecycle', 'DESKTOP_SKIP_SPAWN=1 — using already-running services');
    return;
  }

  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const sharedEnv = {
    DEV_ASSISTENT_DATA_DIR: dataDir,
    API_HOST: '127.0.0.1',
    API_PORT: String(API_PORT),
    API_ALLOW_NULL_ORIGIN: USE_DESK_DIST ? '1' : '0',
    PORT: String(API_PORT),
    ORCHESTRATOR_URL: `http://127.0.0.1:${ORCH_PORT}`,
    ORCHESTRATOR_PORT: String(ORCH_PORT),
    ORCHESTRATOR_HOST: '127.0.0.1',
    VITE_API_URL: `http://127.0.0.1:${API_PORT}`,
  };

  let apiIdentity = await probeApiIdentity(API_PORT);
  if (apiIdentity === 'foreign') {
    // Common on macOS: leftover Vite/Next on :3001 answering index.html.
    log(
      'lifecycle',
      `Foreign process on :${API_PORT} (not our API) — freeing port`,
    );
    await killProcessOnPort(API_PORT);
    apiIdentity = await probeApiIdentity(API_PORT);
    if (apiIdentity === 'foreign') {
      throw new Error(
        `A porta ${API_PORT} já está em uso por outro programa (não é a API do Dev Assistant). Feche-o ou defina outra porta com API_PORT=<porta> e abra o app de novo.`,
      );
    }
  }
  const apiHealth = apiIdentity === 'api';
  const apiSessionOk = apiHealth
    ? await probeHttp(`http://127.0.0.1:${API_PORT}/session`, 3500)
    : false;
  if (apiHealth && apiSessionOk) {
    log('lifecycle', `API already on :${API_PORT} — skip spawn`);
  } else {
    if (apiHealth && !apiSessionOk) {
      log(
        'lifecycle',
        `API on :${API_PORT} unhealthy (/session hang) — replacing process`,
      );
      await killProcessOnPort(API_PORT);
    } else if (!apiHealth) {
      // Ensure listen slot is free before bind (zombie listener, etc.).
      await killProcessOnPort(API_PORT);
    }
    const { entry: apiEntry, cwd: apiCwd } = resolveApiLayout();
    if (!fs.existsSync(apiEntry)) {
      throw new Error(
        `API build missing: ${apiEntry}. Run npm run build -w apps/api first.`,
      );
    }
    // Electron binary as Node (dev + packaged).
    spawnManaged('api', process.execPath, [apiEntry], {
      cwd: apiCwd,
      env: {
        ...sharedEnv,
        ELECTRON_RUN_AS_NODE: '1',
      },
    });
  }

  const orchUp = await probeHttp(`http://127.0.0.1:${ORCH_PORT}/health`);
  if (orchUp) {
    log('lifecycle', `Orchestrator already on :${ORCH_PORT} — skip spawn`);
  } else {
    const launch = resolveOrchestratorLaunch();
    if (launch.mode === 'binary' && !fs.existsSync(launch.command)) {
      throw new Error(
        `Orchestrator binary missing: ${launch.command}. Run npm run build:orchestrator.`,
      );
    }
    spawnManaged('orchestrator', launch.command, launch.args, {
      cwd: launch.cwd,
      env: sharedEnv,
    });
  }

  if (!USE_DESK_DIST) {
    const deskUp = await probeHttp(`http://127.0.0.1:${DESK_PORT}`);
    if (deskUp) {
      log('lifecycle', `Desk Vite already on :${DESK_PORT} — skip spawn`);
    } else {
      const deskRoot = path.join(__dirname, 'desk');
      const viteCli = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
      spawnManaged(
        'desk',
        process.execPath,
        [
          viteCli,
          '--config',
          path.join(deskRoot, 'vite.config.ts'),
          '--host',
          '127.0.0.1',
          '--port',
          String(DESK_PORT),
        ],
        {
          cwd: __dirname,
          env: {
            ...sharedEnv,
            ELECTRON_RUN_AS_NODE: '1',
          },
        },
      );
    }
  }
}

function broadcastWindowState(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('desk:window-state', {
    maximized: win.isMaximized(),
  });
}

async function createWindow() {
  const iconPath = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Dev Assistant',
    backgroundColor: '#0f1011',
    frame: false,
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('maximize', () => broadcastWindowState(win));
  win.on('unmaximize', () => broadcastWindowState(win));

  win.on('closed', () => {
    if (!quitting) {
      app.quit();
    }
  });

  if (USE_DESK_DIST) {
    if (!fs.existsSync(DESK_DIST)) {
      throw new Error(
        `Desk build missing: ${DESK_DIST}. Run npm run build:ui -w apps/desktop.`,
      );
    }
    await win.loadFile(DESK_DIST);
  } else {
    await win.loadURL(START_URL);
  }
  mainWindow = win;
  return win;
}

require('./terminal.cjs').registerTerminalIpc();

ipcMain.handle('desk:pick-directory', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win ?? undefined, {
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const selected = result.filePaths[0];
  return {
    path: selected,
    name: path.basename(selected),
  };
});

ipcMain.handle('desk:window-minimize', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize();
});

ipcMain.handle('desk:window-maximize-toggle', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return false;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
  return win.isMaximized();
});

ipcMain.handle('desk:window-close', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.close();
});

ipcMain.handle('desk:window-is-maximized', (event) => {
  return Boolean(BrowserWindow.fromWebContents(event.sender)?.isMaximized());
});

ipcMain.handle('desk:get-version', () => {
  return app.getVersion();
});

ipcMain.handle('desk:is-packaged', () => {
  return IS_PACKAGED;
});

ipcMain.handle('desk:get-platform', () => {
  return { platform: process.platform, arch: process.arch };
});

ipcMain.handle('desk:open-external', async (_event, url) => {
  if (typeof url !== 'string' || !url.trim()) {
    throw new Error('URL inválida');
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('URL inválida');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Somente HTTPS');
  }
  // Releases e download do instalador ficam neste repo.
  const allowedHost = parsed.hostname === 'github.com';
  const allowedPath =
    parsed.pathname.startsWith('/Gaabrielbernardino/dev-assistent/') ||
    parsed.pathname === '/Gaabrielbernardino/dev-assistent';
  if (!allowedHost || !allowedPath) {
    throw new Error('URL não permitida');
  }
  await shell.openExternal(parsed.toString());
  return true;
});

ipcMain.handle('desk:check-for-updates', async () => {
  try {
    return await checkForAppUpdate();
  } catch (error) {
    log('update', error?.message || String(error));
    throw new Error(
      error?.message
        ? `Falha ao verificar atualizações: ${error.message}`
        : 'Falha ao verificar atualizações',
    );
  }
});

ipcMain.handle('desk:install-update', async (_event, offer) => {
  try {
    return await downloadAndInstallUpdate(offer);
  } catch (error) {
    log('update', error?.message || String(error));
    throw new Error(
      error?.message
        ? `Falha ao instalar atualização: ${error.message}`
        : 'Falha ao instalar atualização',
    );
  }
});

ipcMain.handle('confirm-popup:get-payload', () => {
  return pendingConfirm?.payload ?? null;
});

ipcMain.on('confirm-popup:resolve', (_event, result) => {
  settleConfirm(result ?? null);
});

ipcMain.handle('desk:show-decision-prompt', async (_event, payload) => {
  if (pendingConfirm) {
    settleConfirm(null);
  }

  // Só o popup nativo — sem toast do Windows (evita dois avisos).
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.flashFrame(true);
  }

  return await new Promise((resolve) => {
    pendingConfirm = { payload: payload || {}, resolve };
    openConfirmPopup(payload || {});
  });
});

ipcMain.handle('desk:close-decision-prompt', () => {
  settleConfirm(null);
  return null;
});

ipcMain.handle('desk:notify-attention', (_event, _payload) => {
  // Sem toast do Windows: o popup nativo / mesa já cobrem a atenção.
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.flashFrame(true);
    setTimeout(() => clearMainFlash(), 5000);
  }
  return null;
});

if (process.platform === 'win32') {
  app.setAppUserModelId('com.devassistent.desktop');
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

function fetchPendingConfirmations() {
  return new Promise((resolve) => {
    const req = http.get(
      `http://127.0.0.1:${API_PORT}/orders?status=needs_confirmation`,
      { timeout: 4000 },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            resolve(Array.isArray(parsed) ? parsed : []);
          } catch {
            resolve([]);
          }
        });
      },
    );
    req.on('error', () => resolve([]));
    req.on('timeout', () => {
      req.destroy();
      resolve([]);
    });
  });
}

/** Após restart: só loga/pisca a janela — sem toast do Windows (polui a tela). */
async function resumePendingAttention() {
  try {
    const pending = await fetchPendingConfirmations();
    if (!pending.length) {
      log('resume', 'nenhuma confirmação pendente');
      return;
    }
    log('resume', `pendências=${pending.length} (sem toast OS)`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.flashFrame(true);
      setTimeout(() => clearMainFlash(), 8000);
    }
  } catch (error) {
    log('resume', error?.message || String(error));
  }
}

app.whenReady().then(async () => {
  try {
    if (!gotSingleInstanceLock) return;
    const userData = app.getPath('userData');
    fs.mkdirSync(userData, { recursive: true });
    logFilePath = path.join(userData, 'desktop.log');
    appendLogFile(`\n--- boot ${new Date().toISOString()} ---`);
    log(
      'lifecycle',
      `packaged=${IS_PACKAGED} root=${ROOT} useDeskDist=${USE_DESK_DIST} version=${app.getVersion()} userData=${userData}`,
    );
    await startServices();
    await waitForApi(API_PORT, HEALTH_TIMEOUT_MS);
    // Orquestrador: espera curta; se falhar, a mesa ainda abre (pedido pode degradar).
    try {
      await waitForHttp(`http://127.0.0.1:${ORCH_PORT}/health`, 20_000);
    } catch (orchErr) {
      log('lifecycle', `orchestrator slow/unavailable: ${orchErr?.message || orchErr}`);
    }
    if (!USE_DESK_DIST) {
      await waitForHttp(`http://127.0.0.1:${DESK_PORT}`, HEALTH_TIMEOUT_MS);
    }
    await createWindow();
    // Reclaim de running fica no Nest onModuleInit; aqui só notifica confirmações.
    void resumePendingAttention();
  } catch (error) {
    log('lifecycle', error?.stack || error?.message || String(error));
    const hint = logFilePath ? `\n\nLog: ${logFilePath}` : '';
    dialog.showErrorBox(
      'Dev Assistant',
      `Falha ao iniciar serviços locais.\n\n${error?.message || error}\n\nFeche outras instâncias do app (ou processos nas portas ${API_PORT}/${ORCH_PORT}) e tente de novo.${hint}`,
    );
    stopChildren();
    app.quit();
  }
});

app.on('before-quit', () => {
  quitting = true;
  stopChildren();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', async () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    await createWindow();
  }
});
