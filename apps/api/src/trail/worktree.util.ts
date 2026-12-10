/** Branch da Trilha: `da/<slug>` (ASCII, ≤40 chars no slug). */
export function trailBranchName(titleOrSlug: string): string {
  const slug = titleOrSlug
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  const safe = slug || 'worker';
  return `da/${safe}`;
}

/** Pasta relativa sob `.da/worktrees/` (sem `da/`). */
export function trailWorktreeDirName(branch: string): string {
  return branch
    .replace(/^da\//, '')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'worker';
}
