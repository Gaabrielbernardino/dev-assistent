import type {
  AgentBackendId,
  CursorModelInfo,
  ModelSelection,
} from "@/lib/api";
import { brandIconClassName, modelBrandIconSrc } from "./agent-icons";
import { CascadePicker, type CascadeItem } from "./cascade-picker";

function optimizeLabel(value: string): string {
  if (value === "cost") return "Custo";
  if (value === "intelligence") return "Inteligência";
  if (value === "balanced") return "Equilíbrio";
  return value;
}

function paramValueLabel(paramId: string, value: string): string {
  if (paramId === "optimize_for") return optimizeLabel(value);
  if (paramId === "effort") {
    if (value === "low") return "Low";
    if (value === "medium") return "Medium";
    if (value === "high") return "High";
    if (value === "xhigh") return "XHigh";
    if (value === "max") return "Max";
  }
  return value;
}

function modelDisplayName(model: CursorModelInfo): string {
  if (model.id === "auto-smart" || model.id === "auto") return "Auto";
  return model.displayName || model.id;
}

/** Nome curto do modelo (catálogo se houver; senão o id cru). */
export function modelNameForId(
  id: string | null | undefined,
  models: CursorModelInfo[],
): string | null {
  const trimmed = id?.trim();
  if (!trimmed) return null;
  const model = models.find((item) => item.id === trimmed);
  if (model) return modelDisplayName(model);
  if (trimmed === "auto-smart" || trimmed === "auto") return "Auto";
  return trimmed;
}

function effortSideParams(model: CursorModelInfo | null | undefined) {
  return (model?.parameters ?? []).filter((parameter) => {
    const key = `${parameter.id} ${parameter.displayName || ""}`.toLowerCase();
    return (
      key.includes("effort") ||
      key.includes("reasoning") ||
      key.includes("fast") ||
      parameter.id === "optimize_for" ||
      key.includes("optimize")
    );
  });
}

/** Só aceita ids de catálogo — evita chip com texto conversacional (ex.: saída de `claude models`). */
function looksLikeModelId(id: string): boolean {
  return /^[a-z0-9][a-z0-9._:/-]{1,79}$/i.test(id) && /[-._:/0-9]/.test(id);
}

export function formatModelSelectionLabel(
  selection: ModelSelection | null | undefined,
  models: CursorModelInfo[],
): string | null {
  if (!selection?.id && models.length === 0) return null;
  const selectedId = selection?.id || models[0]?.id;
  if (!selectedId) return null;
  const model = models.find((item) => item.id === selectedId) ?? null;
  // Seleção conhecida fora do catálogo carregado (ex.: failover Gemini
  // antes do refresh) — não cair no models[0] errado.
  if (!model) {
    if (!selection?.id || !looksLikeModelId(selectedId)) {
      const fallback = models[0];
      return fallback ? modelDisplayName(fallback) : null;
    }
    const effort = selection.params?.find((param) => param.id === "effort")
      ?.value;
    return effort
      ? `${selectedId} · ${paramValueLabel("effort", effort)}`
      : selectedId;
  }
  const parts = [modelDisplayName(model)];
  for (const definition of model.parameters ?? []) {
    const chosen =
      selection?.params?.find((param) => param.id === definition.id)?.value ||
      definition.values[0]?.value;
    if (!chosen) continue;
    parts.push(
      definition.values.find((item) => item.value === chosen)?.displayName ||
        paramValueLabel(definition.id, chosen),
    );
  }
  return parts.join(" · ");
}

function buildSelection(
  models: CursorModelInfo[],
  selection: ModelSelection | null,
  id: string,
  overrides?: Record<string, string>,
): ModelSelection {
  const model = models.find((item) => item.id === id);
  const params: NonNullable<ModelSelection["params"]> = [];
  for (const definition of model?.parameters ?? []) {
    const fromOverride = overrides?.[definition.id];
    const fromCurrent = selection?.params?.find(
      (param) => param.id === definition.id,
    )?.value;
    const keep =
      (fromOverride &&
        definition.values.some((value) => value.value === fromOverride) &&
        fromOverride) ||
      (fromCurrent &&
        definition.values.some((value) => value.value === fromCurrent) &&
        fromCurrent) ||
      definition.values[0]?.value;
    if (keep) {
      params.push({ id: definition.id, value: keep });
    }
  }
  return params.length > 0 ? { id, params } : { id };
}

export function ModelPicker({
  models,
  selection,
  disabled,
  onChange,
  label = "Modelos",
  provider = null,
  locked,
  onRefresh,
}: {
  models: CursorModelInfo[];
  selection: ModelSelection | null;
  disabled?: boolean;
  onChange: (next: ModelSelection) => void;
  label?: string;
  provider?: AgentBackendId | null;
  /** Modo Inteligente: modelos bloqueados (espelham o roteador). */
  locked?: boolean;
  onRefresh?: () => void | Promise<void>;
}) {
  if (models.length === 0) return null;

  const selectedId = selection?.id || models[0]?.id || "auto-smart";
  const summary = formatModelSelectionLabel(selection, models) || "—";
  const chipIconSrc = modelBrandIconSrc(selection?.id || models[0]?.id, provider);

  const items: CascadeItem[] = models.map((model) => {
    const iconSrc = modelBrandIconSrc(model.id, provider);
    const sideParams = effortSideParams(model);
    return {
      id: model.id,
      label: modelDisplayName(model),
      icon: iconSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={iconSrc}
          alt=""
          width={16}
          height={16}
          className={`h-4 w-4 shrink-0 ${brandIconClassName(iconSrc)}`}
        />
      ) : undefined,
      onSelect: () => onChange(buildSelection(models, selection, model.id)),
      levels:
        sideParams.length > 0
          ? {
              heading: sideParams[0]?.displayName || "Nível",
              options: sideParams.flatMap((parameter) => {
                const current =
                  (model.id === selection?.id
                    ? selection?.params?.find(
                        (param) => param.id === parameter.id,
                      )?.value
                    : null) ||
                  parameter.values[0]?.value ||
                  "";
                return parameter.values.map((value) => ({
                  key: `${parameter.id}-${value.value}`,
                  label:
                    value.displayName ||
                    paramValueLabel(parameter.id, value.value),
                  active: value.value === current,
                  onSelect: () =>
                    onChange(
                      buildSelection(models, selection, model.id, {
                        [parameter.id]: value.value,
                      }),
                    ),
                }));
              }),
            }
          : null,
    };
  });

  return (
    <CascadePicker
      heading={label}
      items={items}
      selectedId={selectedId}
      disabled={Boolean(disabled || locked)}
      onRefresh={onRefresh}
      // Só o Ollama: a consulta é local e rápida; os outros abrem CLI ou rede.
      refreshOnOpen={provider === "ollama"}
      chipTitle={locked ? `Inteligente — último escolhido: ${summary}` : summary}
      chip={
        <>
          {chipIconSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={chipIconSrc}
              alt=""
              width={14}
              height={14}
              className={`h-3.5 w-3.5 shrink-0 ${brandIconClassName(chipIconSrc)}`}
            />
          ) : (
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-success" />
          )}
          <span className="truncate">{summary}</span>
        </>
      }
    />
  );
}
