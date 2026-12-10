import { describe, expect, it } from 'vitest';
import { resolveDirectPkgPlan } from './direct-pkg.js';

describe('resolveDirectPkgPlan', () => {
  it('parseia npm / yarn / pnpm / bun install|add', () => {
    expect(resolveDirectPkgPlan(null, 'npm install lodash')).toEqual({
      bin: 'npm',
      args: ['install', 'lodash'],
      label: 'npm install lodash',
    });
    expect(resolveDirectPkgPlan(null, 'pnpm add zod')).toEqual({
      bin: 'pnpm',
      args: ['add', 'zod'],
      label: 'pnpm add zod',
    });
    expect(resolveDirectPkgPlan(null, 'yarn add react')).toEqual({
      bin: 'yarn',
      args: ['add', 'react'],
      label: 'yarn add react',
    });
    expect(resolveDirectPkgPlan(null, 'bun add hono')).toEqual({
      bin: 'bun',
      args: ['add', 'hono'],
      label: 'bun add hono',
    });
  });

  it('parseia pip / poetry / cargo / go / composer', () => {
    expect(resolveDirectPkgPlan(null, 'pip install requests')).toEqual({
      bin: 'pip',
      args: ['install', 'requests'],
      label: 'pip install requests',
    });
    expect(resolveDirectPkgPlan(null, 'poetry add fastapi')).toEqual({
      bin: 'poetry',
      args: ['add', 'fastapi'],
      label: 'poetry add fastapi',
    });
    expect(resolveDirectPkgPlan(null, 'cargo add serde')).toEqual({
      bin: 'cargo',
      args: ['add', 'serde'],
      label: 'cargo add serde',
    });
    expect(resolveDirectPkgPlan(null, 'go get golang.org/x/sync')).toEqual({
      bin: 'go',
      args: ['get', 'golang.org/x/sync'],
      label: 'go get golang.org/x/sync',
    });
    expect(resolveDirectPkgPlan(null, 'composer require laravel/pint')).toEqual(
      {
        bin: 'composer',
        args: ['require', 'laravel/pint'],
        label: 'composer require laravel/pint',
      },
    );
  });

  it('aceita NL com gestor explícito', () => {
    expect(resolveDirectPkgPlan(null, 'instala axios com npm')).toEqual({
      bin: 'npm',
      args: ['install', 'axios'],
      label: 'npm install axios',
    });
  });

  it('ignora implementação de feature e npx', () => {
    expect(
      resolveDirectPkgPlan(null, 'implementa a instalação do componente X'),
    ).toBeNull();
    expect(resolveDirectPkgPlan(null, 'npx create-next-app')).toBeNull();
  });

  it('rejeita shell injection nos args', () => {
    expect(
      resolveDirectPkgPlan(null, 'npm install lodash; rm -rf /'),
    ).toBeNull();
  });

  it('roda --version / -v localmente (sem LLM)', () => {
    expect(resolveDirectPkgPlan(null, 'npm --version')).toEqual({
      bin: 'npm',
      args: ['--version'],
      label: 'npm --version',
    });
    expect(resolveDirectPkgPlan(null, 'npm -v')).toEqual({
      bin: 'npm',
      args: ['-v'],
      label: 'npm -v',
    });
    expect(resolveDirectPkgPlan(null, 'node -v')).toEqual({
      bin: 'node',
      args: ['-v'],
      label: 'node -v',
    });
    expect(resolveDirectPkgPlan(null, 'python --version')).toEqual({
      bin: 'python',
      args: ['--version'],
      label: 'python --version',
    });
  });
});
