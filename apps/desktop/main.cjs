'use strict';

const { app, BrowserWindow, Notification, dialog, ipcMain, screen } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..', '..');
const API_PORT = Number(process.env.API_PORT || process.env.PORT || 3001);
const DESK_PORT = Number(process.env.DESK_PORT || 5173);
const ORCH_PORT = Number(process.env.ORCHESTRATOR_PORT || 8000);
const DESK_DIST = path.join(ROOT, 'apps', 'desk', 'dist', 'index.html');
const USE_DESK_DIST =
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

function showOsNotification(title, body) {
  try {
    if (!Notification.isSupported()) return;
    const note = new Notification({
      title: title || 'Dev Assistant',
      body: body || 'Há uma decisão pendente.',
      urgency: 'critical',
      timeoutType: 'never',
    });
    note.on('click', () => {
      if (confirmWindow && !confirmWindow.isDestroyed()) {
        confirmWindow.show();
        confirmWindow.focus();
        return;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    note.show();
  } catch (error) {
    log('notify', error?.message || String(error));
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
  const width = 420;
  const height = payload?.requireCommitMessage ? 360 : 260;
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
  console.log(`[desktop:${scope}] ${line}`);
}

function resolvePython() {
  const win = path.join(ROOT, 'apps', 'orchestrator', '.venv', 'Scripts', 'python.exe');
  const unix = path.join(ROOT, 'apps', 'orchestrator', '.venv', 'bin', 'python');
  if (process.platform === 'win32' && fs.existsSync(win)) return win;
  if (fs.existsSync(unix)) return unix;
  return process.platform === 'win32' ? 'python' : 'python3';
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

async function startServices() {
  if (SKIP_SPAWN) {
    log('lifecycle', 'DESKTOP_SKIP_SPAWN=1 — using already-running services');
    return;
  }

  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const sharedEnv = {
    DEV_ASSISTENT_DATA_DIR: dataDir,
    API_PORT: String(API_PORT),
    PORT: String(API_PORT),
    ORCHESTRATOR_URL: `http://127.0.0.1:${ORCH_PORT}`,
    VITE_API_URL: `http://127.0.0.1:${API_PORT}`,
  };

  const apiUp = await probeHttp(`http://127.0.0.1:${API_PORT}/health`);
  if (apiUp) {
    log('lifecycle', `API already on :${API_PORT} — skip spawn`);
  } else {
    const apiEntry = path.join(ROOT, 'apps', 'api', 'dist', 'main.js');
    if (!fs.existsSync(apiEntry)) {
      throw new Error(
        `API build missing: ${apiEntry}. Run npm run build -w apps/api first.`,
      );
    }
    spawnManaged('api', process.execPath, [apiEntry], {
      cwd: path.join(ROOT, 'apps', 'api'),
      env: sharedEnv,
    });
  }

  const orchUp = await probeHttp(`http://127.0.0.1:${ORCH_PORT}/health`);
  if (orchUp) {
    log('lifecycle', `Orchestrator already on :${ORCH_PORT} — skip spawn`);
  } else {
    const python = resolvePython();
    spawnManaged(
      'orchestrator',
      python,
      [
        '-m',
        'uvicorn',
        'app.main:app',
        '--host',
        '127.0.0.1',
        '--port',
        String(ORCH_PORT),
      ],
      {
        cwd: path.join(ROOT, 'apps', 'orchestrator'),
        env: sharedEnv,
      },
    );
  }

  if (!USE_DESK_DIST) {
    const deskUp = await probeHttp(`http://127.0.0.1:${DESK_PORT}`);
    if (deskUp) {
      log('lifecycle', `Desk Vite already on :${DESK_PORT} — skip spawn`);
    } else {
      const viteCli = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
      spawnManaged(
        'desk',
        process.execPath,
        [viteCli, '--host', '127.0.0.1', '--port', String(DESK_PORT)],
        {
          cwd: path.join(ROOT, 'apps', 'desk'),
          env: sharedEnv,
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
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Dev Assistant',
    backgroundColor: '#0f1011',
    frame: false,
    show: false,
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
      throw new Error(`Desk build missing: ${DESK_DIST}. Run npm run build -w apps/desk.`);
    }
    await win.loadFile(DESK_DIST);
  } else {
    await win.loadURL(START_URL);
  }
  mainWindow = win;
  return win;
}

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

ipcMain.handle('desk:notify-attention', (_event, payload) => {
  showOsNotification(payload?.title, payload?.body);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.flashFrame(true);
    setTimeout(() => clearMainFlash(), 5000);
  }
  return null;
});


if (process.platform === 'win32') {
  app.setAppUserModelId('com.devassistent.desktop');
}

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

/** Após restart: avisa pendências que sobreviveram em orders.json. */
async function resumePendingAttention() {
  try {
    const pending = await fetchPendingConfirmations();
    if (!pending.length) {
      log('resume', 'nenhuma confirmação pendente');
      return;
    }
    const first = pending[0];
    const title =
      pending.length === 1
        ? 'Confirmação pendente'
        : `${pending.length} confirmações pendentes`;
    const body =
      (first && first.confirmationPrompt) ||
      'Há pedidos aguardando decisão após reinício.';
    log('resume', `pendências=${pending.length}`);
    showOsNotification(title, body);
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
    await startServices();
    await waitForHttp(`http://127.0.0.1:${API_PORT}/health`, HEALTH_TIMEOUT_MS);
    if (!USE_DESK_DIST) {
      await waitForHttp(`http://127.0.0.1:${DESK_PORT}`, HEALTH_TIMEOUT_MS);
    }
    await createWindow();
    // Reclaim de running fica no Nest onModuleInit; aqui só notifica confirmações.
    void resumePendingAttention();
  } catch (error) {
    log('lifecycle', error?.stack || error?.message || String(error));
    dialog.showErrorBox(
      'Dev Assistant',
      `Falha ao iniciar serviços locais.\n\n${error?.message || error}`,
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
