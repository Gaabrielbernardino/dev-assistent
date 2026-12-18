'use strict';

// Terminal embutido: um comando por vez (sem PTY), cwd mantido entre comandos.
// Programas interativos (TUI) não são suportados; Ctrl+C encerra o comando atual.

const { ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const sessions = new Map();
let nextId = 1;

function shellFor(command) {
  if (process.platform === 'win32') {
    return {
      cmd: 'powershell.exe',
      args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
    };
  }
  return { cmd: process.env.SHELL || '/bin/bash', args: ['-lc', command] };
}

function killTree(child) {
  if (!child || child.killed) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      windowsHide: true,
    });
  } else {
    child.kill('SIGTERM');
  }
}

function registerTerminalIpc() {
  ipcMain.handle('desk:term-start', (_event, cwd) => {
    const dir = cwd && fs.existsSync(cwd) ? cwd : process.cwd();
    const id = String(nextId++);
    sessions.set(id, { cwd: dir, child: null });
    return { id, cwd: dir, shell: process.platform === 'win32' ? 'powershell' : 'shell' };
  });

  ipcMain.handle('desk:term-exec', (event, id, command) => {
    const s = sessions.get(id);
    if (!s) return { ok: false, cwd: '', code: null };
    if (s.child) return { ok: false, cwd: s.cwd, code: null, busy: true };

    const trimmed = String(command || '').trim();
    const cd = /^cd(?:\s+(?:\/d\s+)?(.*))?$/i.exec(trimmed);
    if (cd) {
      let target = (cd[1] || '').trim().replace(/^["']|["']$/g, '');
      if (!target || target === '~') target = require('node:os').homedir();
      const next = path.resolve(s.cwd, target);
      if (fs.existsSync(next) && fs.statSync(next).isDirectory()) {
        s.cwd = next;
        return { ok: true, cwd: s.cwd, code: 0 };
      }
      event.sender.send('desk:term-data', id, `cd: caminho não encontrado: ${target}\r\n`);
      return { ok: false, cwd: s.cwd, code: 1 };
    }
    if (!trimmed) return { ok: true, cwd: s.cwd, code: 0 };

    const { cmd, args } = shellFor(trimmed);
    return new Promise((resolve) => {
      const child = spawn(cmd, args, {
        cwd: s.cwd,
        windowsHide: true,
        env: { ...process.env, FORCE_COLOR: '1' },
      });
      s.child = child;
      const send = (buf) =>
        event.sender.send('desk:term-data', id, buf.toString('utf8').replace(/\r?\n/g, '\r\n'));
      child.stdout.on('data', send);
      child.stderr.on('data', send);
      child.on('error', (err) => {
        send(Buffer.from(`${err.message}\n`));
      });
      child.on('close', (code) => {
        s.child = null;
        resolve({ ok: code === 0, cwd: s.cwd, code });
      });
    });
  });

  ipcMain.handle('desk:term-write', (_event, id, data) => {
    sessions.get(id)?.child?.stdin?.write(data);
  });

  ipcMain.handle('desk:term-interrupt', (_event, id) => {
    killTree(sessions.get(id)?.child);
  });

  ipcMain.handle('desk:term-dispose', (_event, id) => {
    const s = sessions.get(id);
    if (s) killTree(s.child);
    sessions.delete(id);
  });

  // Portas em escuta (aba "Portas"). Windows: netstat; demais: ss.
  ipcMain.handle('desk:term-ports', async () => {
    const run = (cmd, args) =>
      new Promise((resolve) => {
        const p = spawn(cmd, args, { windowsHide: true });
        let out = '';
        p.stdout.on('data', (d) => (out += d.toString('utf8')));
        p.on('error', () => resolve(''));
        p.on('close', () => resolve(out));
      });
    const ports = [];
    if (process.platform === 'win32') {
      const out = await run('netstat', ['-ano', '-p', 'TCP']);
      for (const line of out.split(/\r?\n/)) {
        const m = /^\s*TCP\s+(\S+):(\d+)\s+\S+\s+LISTENING\s+(\d+)/i.exec(line);
        if (m) ports.push({ port: Number(m[2]), address: m[1], pid: Number(m[3]) });
      }
    } else {
      const out = await run('ss', ['-ltnp']);
      for (const line of out.split(/\r?\n/).slice(1)) {
        const m = /LISTEN\s+\d+\s+\d+\s+\S+?:(\d+)\s+\S+/.exec(line);
        if (m) ports.push({ port: Number(m[1]), address: '', pid: null });
      }
    }
    const seen = new Set();
    return ports
      .filter((p) => (seen.has(p.port) ? false : seen.add(p.port)))
      .sort((a, b) => a.port - b.port);
  });
}

module.exports = { registerTerminalIpc };
