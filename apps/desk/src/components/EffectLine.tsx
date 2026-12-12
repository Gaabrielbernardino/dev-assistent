export interface EffectLineProps {
  effect?: string | null;
  limits?: string | null;
  className?: string;
}

export function EffectLine({ effect, limits, className = "" }: EffectLineProps) {
  if (!effect?.trim()) return null;
  return (
    <div
      className={`rounded-lg border border-line bg-subtle px-3 py-2 ${className}`}
      aria-label="O que vai acontecer"
    >
      <p className="text-sm leading-relaxed text-fg">{effect}</p>
      {limits?.trim() ? (
        <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">{limits}</p>
      ) : null}
    </div>
  );
}

/** Mantém a mensagem de commit do tradutor igual à que o usuário está editando. */
export function effectWithCommitMessage(
  effect: string | null | undefined,
  originalMessage: string | null | undefined,
  currentMessage: string | null | undefined,
): string | null {
  if (!effect) return null;
  const original = originalMessage?.trim();
  const current = currentMessage?.trim();
  if (!original || !current || original === current) return effect;
  return effect.replace(`“${original}”`, `“${current}”`);
}
