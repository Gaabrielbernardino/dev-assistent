import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { MesaAsk } from "@/lib/api";

const KIND_LABEL: Record<MesaAsk["kind"], string> = {
  questions: "Perguntas",
  definitions: "Definições",
  gate: "Portão da etapa",
};

export function BuildUserAskCard({
  ask,
  busy,
  onSubmit,
}: {
  ask: MesaAsk;
  busy?: boolean;
  onSubmit: (answers: Array<{ itemId: string; value: string }>) => void;
}) {
  const items = ask.items;
  const textareaId = useId();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const item of items) map[item.id] = "";
    return map;
  });

  const current = items[step] ?? null;
  const total = items.length;
  const draft = current ? (values[current.id] ?? "") : "";
  const canAdvance = draft.trim().length > 0;
  const isLast = step >= total - 1;

  const recommended = useMemo(
    () => current?.options?.find((o) => o.recommended) ?? null,
    [current],
  );
  const hints = current?.options ?? [];

  const askKey = `${ask.kind}:${ask.title}:${items.map((i) => i.id).join(",")}`;
  useEffect(() => {
    setStep(0);
    const map: Record<string, string> = {};
    for (const item of ask.items) map[item.id] = "";
    setValues(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset só quando a solicitação muda
  }, [askKey]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 88), 200)}px`;
    el.focus();
  }, [step, draft]);

  function setDraft(next: string) {
    if (!current) return;
    setValues((prev) => ({ ...prev, [current.id]: next }));
  }

  function goNext() {
    if (!canAdvance || busy) return;
    if (!isLast) {
      setStep((s) => s + 1);
      return;
    }
    onSubmit(
      items.map((item) => ({
        itemId: item.id,
        value: (values[item.id] ?? "").trim(),
      })),
    );
  }

  if (!current) return null;

  return (
    <section className="ui-card overflow-hidden border-accent/25">
      <header className="ui-card-header bg-accent-soft/40">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-accent">
            {KIND_LABEL[ask.kind]} · etapa {step + 1} de {total}
          </p>
          <h3 className="mt-0.5 truncate text-sm font-medium text-fg">
            {ask.title}
          </h3>
        </div>
      </header>

      <div className="space-y-3 px-4 py-3.5">
        {ask.summary && step === 0 ? (
          <p className="text-[13px] leading-relaxed text-fg-muted">
            {ask.summary}
          </p>
        ) : null}

        <div className="flex gap-1.5" aria-hidden>
          {items.map((item, i) => (
            <span
              key={item.id}
              className={[
                "h-1 flex-1 rounded-full transition-colors",
                i < step
                  ? "bg-success/70"
                  : i === step
                    ? "bg-accent"
                    : "bg-line",
              ].join(" ")}
            />
          ))}
        </div>

        <div className="space-y-2">
          <label
            htmlFor={textareaId}
            className="block text-[14px] font-medium leading-snug text-fg"
          >
            {current.prompt}
          </label>

          {hints.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {hints.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={busy}
                  onClick={() => setDraft(opt.label)}
                  className={[
                    "rounded-lg border px-2.5 py-1 text-left text-[12px] transition-colors",
                    draft === opt.label
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-subtle/50 text-fg-muted hover:border-accent/40 hover:text-fg",
                  ].join(" ")}
                >
                  {opt.label}
                  {opt.recommended ? (
                    <span className="ml-1.5 text-[10px] uppercase tracking-wide text-accent">
                      rec.
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}

          {recommended && !draft.trim() ? (
            <p className="text-[11px] text-fg-muted">
              Sugestão: {recommended.label}
            </p>
          ) : null}

          <textarea
            id={textareaId}
            ref={textareaRef}
            disabled={busy}
            value={draft}
            rows={3}
            placeholder="Escreva sua resposta aqui…"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                goNext();
              }
            }}
            className="ui-input min-h-[5.5rem] w-full resize-none py-2.5 text-[14px] leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {step > 0 ? (
            <button
              type="button"
              disabled={busy}
              className="ui-btn ui-btn-ghost ui-btn-sm"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              Voltar
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy || !canAdvance}
            className="ui-btn ui-btn-primary ui-btn-sm"
            onClick={goNext}
          >
            {isLast ? "Enviar e continuar" : "Próxima"}
          </button>
          <span className="ml-auto text-[11px] text-fg-muted">
            ⌘/Ctrl + Enter
          </span>
        </div>
      </div>
    </section>
  );
}
