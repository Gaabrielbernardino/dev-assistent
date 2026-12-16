import type { ChangedFile } from './git-changes.js';

/** Origem do flag de alto impacto (métricas / UI). */
export type HighImpactSource = 'utterance' | 'operation' | 'diff';

/** Limiar: muitos arquivos tocados ⇒ pedir aceite para manter. */
export const DIFF_HIGH_IMPACT_MAX_FILES = 12;
/** Limiar: muitas linhas +/- ⇒ pedir aceite para manter. */
export const DIFF_HIGH_IMPACT_MAX_LINES = 400;

/**
 * Paths cujo toque sozinho já é alto impacto (secrets, CI, migrations em massa).
 * Comparado ao path normalizado com `/`.
 */
const SENSITIVE_PATH_RE =
  /(^|\/)(\.env(\.|$)|.*\.(pem|key|p12|pfx)$|secrets?\/|credentials?\b|id_rsa|id_ed25519|\.github\/workflows\/|supabase\/migrations\/|prisma\/migrations\/)/i;

export type DiffImpactAssessment = {
  highImpact: boolean;
  fileCount: number;
  lineCount: number;
  sensitivePaths: string[];
  reasons: string[];
  confirmationPrompt: string;
};

function lineDelta(file: ChangedFile): number {
  const add = file.additions ?? 0;
  const del = file.deletions ?? 0;
  return add + del;
}

export function isSensitivePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return SENSITIVE_PATH_RE.test(normalized);
}

/**
 * Avalia o diff já materializado (baseline → result tree).
 * Não olha a frase do usuário — só tamanho/fluxo da alteração.
 */
export function assessDiffImpact(files: ChangedFile[]): DiffImpactAssessment {
  const fileCount = files.length;
  const lineCount = files.reduce((sum, file) => sum + lineDelta(file), 0);
  const sensitivePaths = files
    .map((file) => file.path)
    .filter((path) => isSensitivePath(path));

  const reasons: string[] = [];
  if (sensitivePaths.length > 0) {
    reasons.push(
      `paths sensíveis (${sensitivePaths.slice(0, 3).join(', ')}${
        sensitivePaths.length > 3 ? '…' : ''
      })`,
    );
  }
  if (fileCount > DIFF_HIGH_IMPACT_MAX_FILES) {
    reasons.push(
      `${fileCount} arquivos (limite ${DIFF_HIGH_IMPACT_MAX_FILES})`,
    );
  }
  if (lineCount > DIFF_HIGH_IMPACT_MAX_LINES) {
    reasons.push(
      `${lineCount} linhas alteradas (limite ${DIFF_HIGH_IMPACT_MAX_LINES})`,
    );
  }

  const highImpact = reasons.length > 0;
  const summaryParts = [
    `${fileCount} arquivo(s)`,
    `${lineCount} linha(s)`,
  ];
  if (sensitivePaths.length) {
    summaryParts.push(`${sensitivePaths.length} sensível(is)`);
  }

  const confirmationPrompt = highImpact
    ? `O agente já alterou o working tree (${summaryParts.join(', ')}). ` +
      `Motivo: ${reasons.join('; ')}. ` +
      `Confirma manter essas mudanças? Recusar desfaz ao snapshot desta solicitação.`
    : '';

  return {
    highImpact,
    fileCount,
    lineCount,
    sensitivePaths,
    reasons,
    confirmationPrompt,
  };
}

/** Prefixa a origem do gate pré-execução a partir do intent do orquestrador. */
export function highImpactSourceFromIntent(
  intent: string | null | undefined,
  highImpact: boolean,
): HighImpactSource | null {
  if (!highImpact) return null;
  if (
    intent === 'commit' ||
    intent === 'push' ||
    intent === 'merge' ||
    intent === 'delete' ||
    intent === 'deploy'
  ) {
    return 'operation';
  }
  return 'utterance';
}
