import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { execFile } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { getCurrentBranch, isGitRepo } from '../agent/git-undo.js';
import {
  trailBranchName,
  trailWorktreeDirName,
} from './worktree.util.js';

const execFileAsync = promisify(execFile);

export type WorktreeCreateResult = {
  worktreePath: string;
  branch: string;
  baseBranch: string;
};

export type WorktreeRemoveResult =
  | { status: 'removed'; worktreePath: string }
  | { status: 'dirty_needs_confirmation'; worktreePath: string };

@Injectable()
export class WorktreeService {
  private readonly logger = new Logger(WorktreeService.name);

  async createWorkerWorktree(input: {
    projectLocalPath: string;
    baseBranch?: string | null;
    titleOrSlug: string;
    /** Se a branch já existir, reusa worktree existente ou falha. */
    branchName?: string;
  }): Promise<WorktreeCreateResult> {
    const root = path.resolve(input.projectLocalPath.trim());
    if (!(await isGitRepo(root))) {
      throw new BadRequestException(
        'Repo git necessário para a Trilha (localPath não é um repositório).',
      );
    }

    const baseBranch =
      (input.baseBranch?.trim() || (await getCurrentBranch(root)) || 'main').replace(
        /^refs\/heads\//,
        '',
      );
    const branch =
      input.branchName?.trim() || trailBranchName(input.titleOrSlug);
    if (!branch.startsWith('da/')) {
      throw new BadRequestException('Branch da Trilha deve usar o prefixo da/');
    }

    const dirName = trailWorktreeDirName(branch);
    const worktreesRoot = path.join(root, '.da', 'worktrees');
    const worktreePath = path.join(worktreesRoot, dirName);

    await mkdir(worktreesRoot, { recursive: true });
    await this.ensureDaGitignore(root);

    if (await pathExists(worktreePath)) {
      if (await isGitRepo(worktreePath)) {
        return { worktreePath, branch, baseBranch };
      }
      throw new ConflictException(
        `Caminho de worktree já existe e não é git: ${worktreePath}`,
      );
    }

    const branchExists = await this.localBranchExists(root, branch);
    let add: { code: number; stderr: string; stdout: string };
    if (branchExists) {
      add = await this.git(root, ['worktree', 'add', worktreePath, branch]);
    } else {
      add = await this.git(root, [
        'worktree',
        'add',
        '-b',
        branch,
        worktreePath,
        baseBranch,
      ]);
    }

    if (add.code !== 0) {
      this.logger.warn(
        `git worktree add falhou (${branch}): ${add.stderr || add.stdout}`,
      );
      throw new ConflictException(
        add.stderr ||
          add.stdout ||
          `Falha ao criar worktree para ${branch}`,
      );
    }

    return { worktreePath, branch, baseBranch };
  }

  /**
   * Remove worktree. Sem `force`, working tree dirty → precisa confirmação.
   */
  async removeWorkerWorktree(input: {
    projectLocalPath: string;
    worktreePath: string;
    force?: boolean;
  }): Promise<WorktreeRemoveResult> {
    const root = path.resolve(input.projectLocalPath.trim());
    const worktreePath = path.resolve(input.worktreePath.trim());
    if (!(await pathExists(worktreePath))) {
      return { status: 'removed', worktreePath };
    }

    const dirty = await this.isDirty(worktreePath);
    if (dirty && !input.force) {
      return { status: 'dirty_needs_confirmation', worktreePath };
    }

    const remove = await this.git(root, [
      'worktree',
      'remove',
      ...(input.force ? (['--force'] as const) : []),
      worktreePath,
    ]);
    if (remove.code !== 0) {
      // Fallback: force se já pediu force; senão reporta dirty/conflict
      if (!input.force) {
        return { status: 'dirty_needs_confirmation', worktreePath };
      }
      throw new ConflictException(
        remove.stderr || remove.stdout || 'Falha ao remover worktree',
      );
    }
    return { status: 'removed', worktreePath };
  }

  async isDirty(worktreePath: string): Promise<boolean> {
    if (!(await pathExists(worktreePath))) return false;
    const status = await this.git(worktreePath, [
      'status',
      '--porcelain',
    ]);
    return status.stdout.trim().length > 0;
  }

  private async localBranchExists(
    root: string,
    branch: string,
  ): Promise<boolean> {
    const result = await this.git(root, [
      'show-ref',
      '--verify',
      '--quiet',
      `refs/heads/${branch}`,
    ]);
    return result.code === 0;
  }

  private async ensureDaGitignore(root: string): Promise<void> {
    const gitignorePath = path.join(root, '.gitignore');
    try {
      await access(gitignorePath);
      const { readFile, writeFile } = await import('node:fs/promises');
      const current = await readFile(gitignorePath, 'utf8');
      if (/(^|[\r\n])\.da\/($|[\r\n])/.test(current)) return;
      const suffix = current.endsWith('\n') || current.length === 0 ? '' : '\n';
      await writeFile(
        gitignorePath,
        `${current}${suffix}\n# Dev Assistant Trail worktrees\n.da/\n`,
        'utf8',
      );
    } catch {
      // sem .gitignore — ok; worktree ainda funciona
    }
  }

  private async git(
    cwd: string,
    args: string[],
  ): Promise<{ stdout: string; stderr: string; code: number }> {
    try {
      const { stdout, stderr } = await execFileAsync('git', args, {
        cwd,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        timeout: 90_000,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_PAGER: 'cat',
          PAGER: 'cat',
          GC_AUTO: '0',
        },
      });
      return {
        stdout: String(stdout ?? '').trim(),
        stderr: String(stderr ?? '').trim(),
        code: 0,
      };
    } catch (error) {
      const err = error as {
        code?: number;
        stdout?: string;
        stderr?: string;
        message?: string;
      };
      return {
        stdout: String(err.stdout ?? '').trim(),
        stderr: String(err.stderr ?? err.message ?? '').trim(),
        code: typeof err.code === 'number' ? err.code : 1,
      };
    }
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}
