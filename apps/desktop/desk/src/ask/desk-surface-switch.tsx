import { memo } from "react";
import type { DeskSurface } from "./desk-surface";

export type DeskSurfaceSwitchProps = {
  buildOpen: boolean;
  deskSurface: DeskSurface;
  hasPendingPlan: boolean;
  onSelectSurface: (surface: DeskSurface) => void;
  onToggleBuild: () => void;
};

export const DeskSurfaceSwitch = memo(function DeskSurfaceSwitch({
  buildOpen,
  deskSurface,
  hasPendingPlan,
  onSelectSurface,
  onToggleBuild,
}: DeskSurfaceSwitchProps) {
  return (
  <div className="desk-no-drag fixed bottom-5 right-5 z-40 flex items-center gap-2">
    <div
      role="group"
      aria-label="Superfície da mesa"
      className="inline-flex h-10 items-center rounded-full border border-line bg-surface/90 p-1 shadow-card backdrop-blur-md"
    >
      {(
        [
          ["ask", "Ask"],
          ["chat", "Chat"],
        ] as const
      ).map(([id, label]) => {
        const active = !buildOpen && deskSurface === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelectSurface(id)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              active
                ? "bg-subtle text-fg"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            {label}
          </button>
        );
      })}
      <button
        type="button"
        aria-pressed={buildOpen}
        title={
          buildOpen
            ? "Voltar às solicitações"
            : "Build: diga o que quer criar, a mesa monta um plano e só começa depois do seu sim"
        }
        onClick={onToggleBuild}
        className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
          buildOpen
            ? "bg-subtle text-fg"
            : "text-fg-muted hover:text-fg"
        }`}
      >
        Build
        {hasPendingPlan ? (
          <span
            role="status"
            aria-label="Plano aguardando confirmação"
            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500"
          />
        ) : null}
      </button>
    </div>
  </div>
  );
});
