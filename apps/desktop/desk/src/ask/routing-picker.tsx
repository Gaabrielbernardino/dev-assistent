import type { RoutingMode, RoutingPreference } from "@/lib/api";
import { CascadePicker, type CascadeItem } from "./cascade-picker";

type Option<T extends string> = {
  value: T;
  label: string;
  description: string;
};

export const ROUTING_MODE_OPTIONS: Option<RoutingMode>[] = [
  {
    value: "manual",
    label: "Manual",
    description: "Você escolhe o agente e o modelo.",
  },
  {
    value: "smart",
    label: "Inteligente",
    description:
      "A mesa escolhe agente, modelo e esforço a partir do que você pede.",
  },
];

export const ROUTING_PREFERENCE_OPTIONS: Option<RoutingPreference>[] = [
  {
    value: "economy",
    label: "Economizar",
    description: "Prefere modelos mais leves. Gasta menos.",
  },
  {
    value: "balanced",
    label: "Equilibrado",
    description: "Equilíbrio entre custo e qualidade.",
  },
  {
    value: "quality",
    label: "Qualidade",
    description: "Prefere modelos mais fortes. Gasta mais.",
  },
];

export function routingPreferenceLabel(value: RoutingPreference): string {
  return (
    ROUTING_PREFERENCE_OPTIONS.find((item) => item.value === value)?.label ??
    value
  );
}

function SparkIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0 text-accent"
      fill="currentColor"
    >
      <path d="M8 1.5l1.45 3.9 3.9 1.45-3.9 1.45L8 12.2 6.55 8.3 2.65 6.85l3.9-1.45L8 1.5Z" />
      <path d="M12.5 10.5l.65 1.6 1.6.65-1.6.65-.65 1.6-.65-1.6-1.6-.65 1.6-.65.65-1.6Z" />
    </svg>
  );
}

function SlidersIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0 text-fg-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <path d="M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6" />
      <circle cx="10" cy="5" r="1.5" />
      <circle cx="6" cy="11" r="1.5" />
    </svg>
  );
}

export type RoutingPatch = {
  mode?: RoutingMode;
  preference?: RoutingPreference;
};

export function RoutingModePicker({
  mode,
  preference,
  disabled,
  onChange,
}: {
  mode: RoutingMode;
  preference: RoutingPreference;
  disabled?: boolean;
  /** Um só patch: escolher uma preferência também liga o Inteligente. */
  onChange: (patch: RoutingPatch) => void;
}) {
  const current =
    ROUTING_MODE_OPTIONS.find((item) => item.value === mode) ??
    ROUTING_MODE_OPTIONS[0]!;

  const items: CascadeItem[] = ROUTING_MODE_OPTIONS.map((option) => ({
    id: option.value,
    label: option.label,
    description: option.description,
    icon: option.value === "smart" ? <SparkIcon /> : <SlidersIcon />,
    onSelect: () => {
      if (option.value !== mode) onChange({ mode: option.value });
    },
    levels:
      option.value === "smart"
        ? {
            heading: "Preferência",
            options: ROUTING_PREFERENCE_OPTIONS.map((pref) => ({
              key: pref.value,
              label: pref.label,
              title: pref.description,
              active: pref.value === preference,
              onSelect: () => {
                const patch: RoutingPatch = {};
                if (mode !== "smart") patch.mode = "smart";
                if (pref.value !== preference) patch.preference = pref.value;
                if (patch.mode || patch.preference) onChange(patch);
              },
            })),
          }
        : null,
  }));

  return (
    <CascadePicker
      heading="Escolha de agente e modelo"
      items={items}
      selectedId={mode}
      disabled={disabled}
      listClassName="w-[16rem]"
      chipTitle={
        mode === "smart"
          ? `${current.label} · ${routingPreferenceLabel(preference)} — ${current.description}`
          : `${current.label} — ${current.description}`
      }
      chip={
        <>
          {mode === "smart" ? <SparkIcon /> : <SlidersIcon />}
          <span className="truncate">
            {mode === "smart"
              ? `${current.label} · ${routingPreferenceLabel(preference)}`
              : current.label}
          </span>
        </>
      }
    />
  );
}
