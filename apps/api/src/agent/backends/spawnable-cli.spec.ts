import { describe, expect, it } from 'vitest';
import {
  preferWindowsExecutable,
  resolveNpmCmdShim,
  toSpawnableCli,
} from './spawnable-cli.js';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('spawnable-cli', () => {
  it('prefere .exe a .cmd', () => {
    expect(
      preferWindowsExecutable([
        'C:\\npm\\agy',
        'C:\\npm\\agy.cmd',
        'C:\\npm\\agy.exe',
      ]),
    ).toBe('C:\\npm\\agy.exe');
  });

  it('usa .cmd quando não há .exe', () => {
    expect(
      preferWindowsExecutable(['C:\\npm\\codex', 'C:\\npm\\codex.cmd']),
    ).toBe('C:\\npm\\codex.cmd');
  });

  it('resolve shim npm para .exe sem cmd.exe', () => {
    const root = path.join(os.tmpdir(), `da-shim-${Date.now()}`);
    const binDir = path.join(
      root,
      'node_modules',
      '@anthropic-ai',
      'claude-code',
      'bin',
    );
    mkdirSync(binDir, { recursive: true });
    const exe = path.join(binDir, 'claude.exe');
    writeFileSync(exe, '');
    const cmd = path.join(root, 'claude.cmd');
    writeFileSync(
      cmd,
      `@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe" %*\r\n`,
    );
    try {
      const resolved = resolveNpmCmdShim(cmd, ['-p', 'hi']);
      expect(resolved?.command.toLowerCase()).toBe(exe.toLowerCase());
      expect(resolved?.args).toEqual(['-p', 'hi']);
      const spawnable = toSpawnableCli(cmd, ['models']);
      expect(spawnable.command.toLowerCase()).toBe(exe.toLowerCase());
      expect(spawnable.command.toLowerCase()).not.toContain('cmd.exe');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('resolve shim npm oficial (%~dp0 + npm-cli.js)', () => {
    const root = path.join(os.tmpdir(), `da-npm-shim-${Date.now()}`);
    const cliDir = path.join(root, 'node_modules', 'npm', 'bin');
    mkdirSync(cliDir, { recursive: true });
    const cliJs = path.join(cliDir, 'npm-cli.js');
    writeFileSync(cliJs, 'console.log("ok")');
    const cmd = path.join(root, 'npm.cmd');
    writeFileSync(
      cmd,
      [
        '@ECHO OFF',
        'SET "NODE_EXE=%~dp0\\node.exe"',
        'SET "NPM_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npm-cli.js"',
        '"%NODE_EXE%" "%NPM_CLI_JS%" %*',
        '',
      ].join('\r\n'),
    );
    try {
      const resolved = resolveNpmCmdShim(cmd, ['--version']);
      expect(resolved?.command.toLowerCase()).not.toContain('cmd.exe');
      expect(resolved?.args.at(-1)?.toLowerCase()).toBe('--version');
      expect(
        resolved?.args.some((a) => a.toLowerCase().endsWith('npm-cli.js')),
      ).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

