import { describe, expect, it } from 'vitest';
import {
  claudePermissionArgs,
  cliSkipPermissionsEnabled,
  codexSandboxMode,
  looksLikeCliPermissionWait,
} from './cli-permissions.js';

describe('cli-permissions', () => {
  it('skip ligado por padrão (doc headless)', () => {
    expect(cliSkipPermissionsEnabled(undefined)).toBe(true);
    expect(cliSkipPermissionsEnabled('')).toBe(true);
  });

  it('desliga só com 0/false', () => {
    expect(cliSkipPermissionsEnabled('0')).toBe(false);
    expect(cliSkipPermissionsEnabled('false')).toBe(false);
    expect(cliSkipPermissionsEnabled('1')).toBe(true);
    expect(cliSkipPermissionsEnabled('true')).toBe(true);
  });

  it('detecta espera de aprovação headless', () => {
    expect(
      looksLikeCliPermissionWait(
        'O Bash exige aprovação neste modo headless',
      ),
    ).toBe(true);
    expect(
      looksLikeCliPermissionWait('Waiting for approval to run command'),
    ).toBe(true);
    expect(looksLikeCliPermissionWait('editando src/app.ts')).toBe(false);
  });

  it('ignora JSON/stream e a palavra solta permission (falso positivo agy)', () => {
    expect(
      looksLikeCliPermissionWait(
        '{"event":"step_update","step_update":{"tool_name":"run_command","permission":"ask"}}',
      ),
    ).toBe(false);
    expect(looksLikeCliPermissionWait('permission mode bypass')).toBe(false);
    expect(
      looksLikeCliPermissionWait(
        'Get-ChildItem -Path apps\\web\\src | Select-String',
      ),
    ).toBe(false);
  });
});

describe('somente leitura (sub-agents)', () => {
  it('Claude: readOnly ignora bypass e nega escrita/shell', () => {
    const args = claudePermissionArgs(true, 'bypassPermissions');
    expect(args).not.toContain('bypassPermissions');
    expect(args.slice(0, 2)).toEqual(['--permission-mode', 'default']);
    const denied = args[args.indexOf('--disallowedTools') + 1];
    for (const tool of ['Edit', 'Write', 'Bash']) {
      expect(denied.split(',')).toContain(tool);
    }
  });

  it('Claude: sem readOnly mantém o modo configurado', () => {
    expect(claudePermissionArgs(false, 'acceptEdits')).toEqual([
      '--permission-mode',
      'acceptEdits',
    ]);
  });

  it('Codex: readOnly força sandbox read-only', () => {
    expect(codexSandboxMode(true, 'danger-full-access')).toBe('read-only');
    expect(codexSandboxMode(undefined, 'workspace-write')).toBe(
      'workspace-write',
    );
  });
});
