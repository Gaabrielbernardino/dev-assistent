import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  PROJECT_FILE_MAX_BYTES,
  ProjectsService,
} from './projects.service.js';

const execFileAsync = promisify(execFile);

describe('ProjectsService', () => {
  let dataDir = '';
  let dataFile = '';
  let workspaceRoot = '';
  const previousDataDir = process.env.DEV_ASSISTENT_DATA_DIR;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'da-projects-'));
    workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'da-workspace-'));
    dataFile = path.join(dataDir, 'projects.json');
    process.env.DEV_ASSISTENT_DATA_DIR = dataDir;
    await writeFile(dataFile, '[]', 'utf8');
  });

  afterEach(async () => {
    if (previousDataDir === undefined) {
      delete process.env.DEV_ASSISTENT_DATA_DIR;
    } else {
      process.env.DEV_ASSISTENT_DATA_DIR = previousDataDir;
    }
    await rm(dataDir, { recursive: true, force: true });
    await rm(workspaceRoot, { recursive: true, force: true });
  });

  it('creates and lists a project with speakable alias (T2)', async () => {
    const service = new ProjectsService();

    const created = await service.create({
      name: 'dev-assistent',
      speakableAlias: 'dev assistente',
    });

    expect(created.slug).toBe('dev-assistent');
    expect(created.speakableAlias).toBe('dev assistente');

    const listed = await service.list();
    expect(listed.some((p) => p.slug === 'dev-assistent')).toBe(true);
  });

  it('creates a blank project folder under parentPath', async () => {
    const service = new ProjectsService();
    const created = await service.createBlank({
      name: 'meu-app',
      parentPath: workspaceRoot,
    });

    expect(created.slug).toBe('meu-app');
    expect(created.localPath).toBe(path.join(workspaceRoot, 'meu-app'));
    await access(created.localPath!);
  });

  it('clones a local git repo into parentPath', async () => {
    const remote = path.join(workspaceRoot, 'remote.git');
    await execFileAsync('git', ['init', '--bare', remote], {
      windowsHide: true,
    });

    const seed = path.join(workspaceRoot, 'seed');
    await mkdir(seed, { recursive: true });
    await execFileAsync('git', ['init'], { cwd: seed, windowsHide: true });
    await execFileAsync('git', ['config', 'user.email', 'test@example.com'], {
      cwd: seed,
      windowsHide: true,
    });
    await execFileAsync('git', ['config', 'user.name', 'Test'], {
      cwd: seed,
      windowsHide: true,
    });
    await writeFile(path.join(seed, 'README.md'), '# seed\n', 'utf8');
    await execFileAsync('git', ['add', 'README.md'], {
      cwd: seed,
      windowsHide: true,
    });
    await execFileAsync('git', ['commit', '-m', 'init'], {
      cwd: seed,
      windowsHide: true,
    });
    await execFileAsync('git', ['remote', 'add', 'origin', remote], {
      cwd: seed,
      windowsHide: true,
    });
    await execFileAsync('git', ['push', '-u', 'origin', 'HEAD'], {
      cwd: seed,
      windowsHide: true,
    });

    const parent = path.join(workspaceRoot, 'clones');
    await mkdir(parent, { recursive: true });
    const service = new ProjectsService();
    const created = await service.cloneFromRemote({
      repoUrl: remote,
      parentPath: parent,
      name: 'cloned-app',
    });

    expect(created.slug).toBe('cloned-app');
    expect(created.localPath).toBe(path.join(parent, 'cloned-app'));
    await access(path.join(created.localPath!, 'README.md'));
  });

  it('writes and rereads .env on the project disk', async () => {
    const service = new ProjectsService();
    const created = await service.createBlank({
      name: 'env-app',
      parentPath: workspaceRoot,
    });
    await writeFile(
      path.join(created.localPath!, '.env'),
      'FOO=1\n',
      'utf8',
    );

    const written = await service.writeProjectFile(created.slug, {
      path: '.env',
      content: 'API_KEY=secret\nFOO=2\n',
    });
    expect(written.path).toBe('.env');
    expect(written.size).toBeGreaterThan(0);

    const disk = await readFile(path.join(created.localPath!, '.env'), 'utf8');
    expect(disk).toBe('API_KEY=secret\nFOO=2\n');

    const read = await service.readProjectFile(created.slug, '.env');
    expect(read.content).toBe('API_KEY=secret\nFOO=2\n');
    expect(read.truncated).toBe(false);
  });

  it('creates a missing file and parent dirs', async () => {
    const service = new ProjectsService();
    const created = await service.createBlank({
      name: 'new-file-app',
      parentPath: workspaceRoot,
    });

    const written = await service.writeProjectFile(created.slug, {
      path: 'config/local.env',
      content: 'KEY=value\n',
    });
    expect(written.path).toBe('config/local.env');
    await access(path.join(created.localPath!, 'config', 'local.env'));
  });

  it('blocks path traversal and absolute paths on write', async () => {
    const service = new ProjectsService();
    const created = await service.createBlank({
      name: 'safe-app',
      parentPath: workspaceRoot,
    });

    await expect(
      service.writeProjectFile(created.slug, {
        path: '../outside.env',
        content: 'x',
      }),
    ).rejects.toThrow(/inválido|fora/i);

    await expect(
      service.writeProjectFile(created.slug, {
        path: path.resolve(workspaceRoot, 'abs.env'),
        content: 'x',
      }),
    ).rejects.toThrow(/inválido/i);
  });

  it('lists project tree with shallow node_modules', async () => {
    const service = new ProjectsService();
    const created = await service.createBlank({
      name: 'tree-app',
      parentPath: workspaceRoot,
    });
    await writeFile(path.join(created.localPath!, 'README.md'), '# hi\n', 'utf8');
    await mkdir(path.join(created.localPath!, 'src'), { recursive: true });
    await writeFile(
      path.join(created.localPath!, 'src', 'main.ts'),
      'export {}\n',
      'utf8',
    );
    await mkdir(path.join(created.localPath!, 'node_modules', 'x'), {
      recursive: true,
    });
    await writeFile(
      path.join(created.localPath!, 'node_modules', 'x', 'index.js'),
      '1\n',
      'utf8',
    );

    const tree = await service.listProjectTree(created.slug);
    expect(tree.files).toContain('README.md');
    expect(tree.files).toContain('src/main.ts');
    expect(tree.dirs).toContain('node_modules');
    expect(tree.dirs).toContain('node_modules/x');
    // shallow: não desce o conteúdo do pacote
    expect(tree.files).not.toContain('node_modules/x/index.js');
  });

  it('rejects content above the size ceiling', async () => {
    const service = new ProjectsService();
    const created = await service.createBlank({
      name: 'big-app',
      parentPath: workspaceRoot,
    });
    const tooBig = 'a'.repeat(PROJECT_FILE_MAX_BYTES + 1);

    await expect(
      service.writeProjectFile(created.slug, {
        path: 'huge.txt',
        content: tooBig,
      }),
    ).rejects.toThrow(/limite/i);
  });
});
