"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CursorModelInfo, ModelSelection } from "@/lib/api";

function optimizeLabel(value: string): string {
  if (value === "cost") return "Custo";
  if (value === "intelligence") return "Inteligência";
  if (value === "balanced") return "Equilíbrio";
  return value;
}

function modelDisplayName(model: CursorModelInfo): string {
  if (model.id === "auto-smart" || model.id === "auto") return "Auto";
  return model.displayName || model.id;
}

function selectionSummary(
  selection: ModelSelection | null,
  models: CursorModelInfo[],
): string {
  const selectedId = selection?.id || models[0]?.id || "auto-smart";
  const model =
    models.find((item) => item.id === selectedId) ?? models[0] ?? null;
  if (!model) return "—";
  const name = modelDisplayName(model);
  const optimize = selection?.params?.find(
    (param) => param.id === "optimize_for",
  )?.value;
  if (
    (model.id === "auto-smart" || model.id === "auto") &&
    optimize
  ) {
    return `${name} · ${optimizeLabel(optimize)}`;
  }
  return name;
}

export function ModelPicker({
  models,
  selection,
  disabled,
  onChange,
}: {
  models: CursorModelInfo[];
  selection: ModelSelection | null;
  disabled?: boolean;
  onChange: (next: ModelSelection) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const listId = useId();

  const selectedId = selection?.id || models[0]?.id || "auto-smart";
  const selectedModel =
    models.find((model) => model.id === selectedId) ?? models[0] ?? null;
  const optimizeParam = selectedModel?.parameters?.find(
    (parameter) => parameter.id === "optimize_for",
  );
  const optimizeValue =
    selection?.params?.find((param) => param.id === "optimize_for")?.value ||
    optimizeParam?.values[0]?.value ||
    "balanced";

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (models.length === 0) return null;

  function pickModel(id: string) {
    const model = models.find((item) => item.id === id);
    const optimize = model?.parameters?.find(
      (parameter) => parameter.id === "optimize_for",
    );
    if (optimize?.values.length) {
      const keep =
        optimize.values.some((value) => value.value === optimizeValue)
          ? optimizeValue
          : optimize.values[0]?.value || "balanced";
      onChange({
        id,
        params: [{ id: "optimize_for", value: keep }],
      });
      return;
    }
    onChange({ id });
    setOpen(false);
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <span>Modelo: </span>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1 font-medium text-[var(--ink)] underline-offset-2 transition hover:underline disabled:opacity-45"
      >
        <strong className="font-medium">{selectionSummary(selection, models)}</strong>
        <span aria-hidden className="text-[10px] text-[#111]/45">
          ▾
        </span>
      </button>

      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Modelos Cursor"
          className="absolute left-0 top-[calc(100%+6px)] z-30 min-w-[14rem] overflow-hidden rounded-xl border border-[var(--line)] bg-white shadow-[0_18px_40px_-24px_rgba(17,17,17,0.55)]"
        >
          <ul className="max-h-56 overflow-y-auto py-1">
            {models.map((model) => {
              const active = model.id === selectedId;
              return (
                <li key={model.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    disabled={disabled}
                    onClick={() => pickModel(model.id)}
                    className={`flex w-full items-start px-3 py-2 text-left text-xs transition ${
                      active
                        ? "bg-[#111]/06 text-[var(--ink)]"
                        : "text-[var(--ink)] hover:bg-[#111]/04"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {modelDisplayName(model)}
                      </span>
                      {model.description ? (
                        <span className="mt-0.5 block text-[10px] leading-snug text-[var(--muted)]">
                          {model.description}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {optimizeParam ? (
            <div className="border-t border-[var(--line)] bg-[var(--paper)]/80 px-3 py-2">
              <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-[#111]/45">
                {optimizeParam.displayName || "Otimizar para"}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {optimizeParam.values.map((value) => {
                  const active = value.value === optimizeValue;
                  return (
                    <button
                      key={value.value}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        onChange({
                          id: selectedId,
                          params: [
                            { id: "optimize_for", value: value.value },
                          ],
                        });
                        setOpen(false);
                      }}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-45 ${
                        active
                          ? "bg-[var(--ink)] text-[#f3f2ee]"
                          : "border border-[#111]/16 bg-white text-[var(--ink)] hover:border-[#111]/35"
                      }`}
                    >
                      {value.displayName || optimizeLabel(value.value)}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
