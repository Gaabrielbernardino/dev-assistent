import { ConflictException, Injectable } from '@nestjs/common';
import os from 'node:os';
import path from 'node:path';
import {
  createSessionWorktree,
  ensureSessionWorktree,
  inspectSessionWorktree,
  integrateSessionWorktree,
  previewWorktreeIntegration,
  removeSessionWorktree,
  type SessionWorktree,
  type WorktreeIntegration,
  type WorktreeWork,
} from '../agent/git-worktrees.js';

/**
 * Fora do repositório de propósito: dentro dele, build, busca e watchers do
 * projeto enxergariam cada cópia como código duplicado.
 */
export function resolveWorktreesRoot(): string {
  const fromEnv = process.env.DEV_ASSISTENT_WORKTREES_DIR?.trim();
  return fromEnv
    ? path.resolve(fromEnv)
    : path.join(os.homedir(), '.dev-assistent', 'worktrees');
}

@Injectable()
export class WorktreeService {
  create(input: {
    repoPath: string;
    sessionId: string;
    title: string;
  }): Promise<SessionWorktree> {
    return asConflict(() =>
      createSessionWorktree({ root: resolveWorktreesRoot(), ...input }),
    );
  }

  ensure(worktree: SessionWorktree): Promise<string> {
    return asConflict(() => ensureSessionWorktree(worktree));
  }

  inspect(worktree: SessionWorktree): Promise<WorktreeWork> {
    return asConflict(() => inspectSessionWorktree(worktree));
  }

  preview(worktree: SessionWorktree): Promise<WorktreeIntegration> {
    return asConflict(() => previewWorktreeIntegration(worktree));
  }

  integrate(
    worktree: SessionWorktree,
    message: string,
  ): Promise<{ targetBranch: string; files: number }> {
    return asConflict(() => integrateSessionWorktree(worktree, message));
  }

  remove(worktree: SessionWorktree): Promise<{ recoveryRefs: string[] }> {
    return asConflict(() =>
      removeSessionWorktree(resolveWorktreesRoot(), worktree),
    );
  }
}

/** Falha de git vira 409 com o motivo, em vez de erro 500 genérico. */
async function asConflict<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw new ConflictException(
      error instanceof Error ? error.message : String(error),
    );
  }
}
