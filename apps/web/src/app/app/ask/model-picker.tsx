"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CursorModelInfo, ModelSelection } from "@/lib/api";
import { modelBrandIconSrc } from "./agent-icons";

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
  const model =
    models.find((item) => item.id === selectedId) ?? models[0] ?? null;
  if (!model) {
    return looksLikeModelId(selectedId) ? selectedId : null;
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
}: {
  models: CursorModelInfo[];
  selection: ModelSelection | null;
  disabled?: boolean;
  onChange: (next: ModelSelection) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draftModelId, setDraftModelId] = useState<string | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const listId = useId();

  const selectedId = selection?.id || models[0]?.id || "auto-smart";
  const focusModelId = draftModelId || selectedId;
  const focusModel =
    models.find((model) => model.id === focusModelId) ?? models[0] ?? null;
  const sideParams = effortSideParams(focusModel);
  const summary = formatModelSelectionLabel(selection, models) || "—";

  useEffect(() => {
    if (!open) {
      setDraftModelId(null);
      return;
    }
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setDraftModelId(null);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setDraftModelId(null);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (models.length === 0) return null;

  function previewModel(id: string) {
    setDraftModelId(id);
  }

  function pickModel(id: string) {
    const model = models.find((item) => item.id === id);
    const next = buildSelection(models, selection, id);
    if (effortSideParams(model).length > 0) {
      setDraftModelId(id);
      return;
    }
    onChange(next);
    setOpen(false);
    setDraftModelId(null);
  }

  function pickParam(paramId: string, value: string) {
    const modelId = draftModelId || selectedId;
    onChange(buildSelection(models, selection, modelId, { [paramId]: value }));
    setOpen(false);
    setDraftModelId(null);
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((prev) => !prev)}
        title={summary}
        className={`inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium text-[var(--ink)] transition disabled:opacity-45 ${
          open
            ? "border-[#111]/40 bg-white"
            : "border-[#111]/18 bg-white/80 hover:border-[#111]/40"
        }`}
      >
        {modelBrandIconSrc(selection?.id || models[0]?.id) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={modelBrandIconSrc(selection?.id || models[0]?.id)!}
            alt=""
            width={14}
            height={14}
            className="h-3.5 w-3.5 shrink-0 object-contain"
          />
        ) : (
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[#0b6f66]" />
        )}
        <span className="truncate">{summary}</span>
      </button>

      {open ? (
        <div
          id={listId}
          className="absolute left-0 top-[calc(100%+0.4rem)] z-30 flex origin-top-left animate-[ask-pop_140ms_cubic-bezier(0.16,1,0.3,1)] overflow-hidden rounded-2xl border border-[var(--line)] bg-[#f4f3ef] shadow-[0_20px_48px_-28px_rgba(17,17,17,0.6)]"
        >
          <div className="flex min-w-[13.5rem] flex-col bg-white/70">
            <div className="px-3.5 pb-1.5 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#111]/40">
                {label}
              </p>
            </div>
            <ul
              role="listbox"
              aria-label={label}
              className="max-h-72 overflow-y-auto px-1.5 pb-1.5 pt-1"
            >
            {models.map((model) => {
              const active = model.id === focusModelId;
              return (
                <li
                  key={model.id}
                  onMouseEnter={() => previewModel(model.id)}
                  onFocus={() => previewModel(model.id)}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    disabled={disabled}
                    onClick={() => pickModel(model.id)}
                    className={`group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition duration-150 ${
                      active
                        ? "bg-[#0b6f66]/12 text-[var(--ink)] ring-1 ring-[#0b6f66]/25"
                        : "text-[var(--ink)] hover:bg-[#0b6f66]/08 hover:ring-1 hover:ring-[#0b6f66]/18"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2 font-medium transition group-hover:translate-x-0.5">
                      {modelBrandIconSrc(model.id) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={modelBrandIconSrc(model.id)!}
                          alt=""
                          width={16}
                          height={16}
                          className="h-4 w-4 shrink-0 object-contain"
                        />
                      ) : null}
                      <span className="truncate">{modelDisplayName(model)}</span>
                    </span>
                    {effortSideParams(model).length > 0 ? (
                      <span
                        aria-hidden
                        className={`text-[10px] transition duration-150 ${
                          active
                            ? "translate-x-0.5 text-[#0b6f66]"
                            : "text-[#111]/30 group-hover:translate-x-0.5 group-hover:text-[#0b6f66]/80"
                        }`}
                      >
                        ›
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
            </ul>
          </div>

          {sideParams.length > 0 ? (
            <div
              role="listbox"
              aria-label="Nível do modelo"
              className="max-h-72 min-w-[8.5rem] overflow-y-auto border-l border-[var(--line)] bg-white/40 px-1.5 pb-1.5 pt-0"
            >
              <p className="px-2.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#111]/40">
                {sideParams[0]?.displayName || "Nível"}
              </p>
              {sideParams.map((parameter) => {
                const current =
                  (focusModelId === selection?.id
                    ? selection?.params?.find(
                        (param) => param.id === parameter.id,
                      )?.value
                    : null) ||
                  parameter.values[0]?.value ||
                  "";
                return parameter.values.map((value) => {
                  const active = value.value === current;
                  return (
                    <button
                      key={`${parameter.id}-${value.value}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      disabled={disabled}
                      onClick={() => pickParam(parameter.id, value.value)}
                      className={`flex w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium transition duration-150 disabled:opacity-45 ${
                        active
                          ? "bg-[var(--ink)] text-[#f3f2ee] shadow-sm"
                          : "text-[var(--ink)] hover:bg-[#0b6f66]/12 hover:text-[#0b6f66] hover:ring-1 hover:ring-[#0b6f66]/20"
                      }`}
                    >
                      {value.displayName ||
                        paramValueLabel(parameter.id, value.value)}
                    </button>
                  );
                });
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
