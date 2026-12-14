import { useEffect, useRef, useState } from "react";
import { getProjectFile, putProjectFile } from "@/lib/api";

export function ProjectFileView({
  projectSlug,
  path,
  onClose,
  onShowDiff,
  onSaved,
  startEditing = false,
}: {
  projectSlug: string;
  path: string;
  onClose: () => void;
  /** Volta para o diff da solicitação (quando aberto a partir do painel Arquivos). */
  onShowDiff?: () => void;
  /** Após gravar no disco — pai invalida painel/diff. */
  onSaved?: () => void;
  /** true = já entra editando (vindo do botão Editar do diff). */
  startEditing?: boolean;
}) {
  const [content, setContent] = useState<string>("");
  const [baseline, setBaseline] = useState<string>("");
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [editing, setEditing] = useState(startEditing);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const savedTimerRef = useRef<number | undefined>(undefined);

  const dirty = !truncated && content !== baseline;
  const forceReadOnly = truncated;
  const showEditor = editing && !forceReadOnly;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSaveError(null);
    setSavedFlash(false);
    setContent("");
    setBaseline("");
    setTruncated(false);
    setEditing(startEditing);
    void getProjectFile(projectSlug, path)
      .then((file) => {
        if (cancelled) return;
        setContent(file.content);
        setBaseline(file.content);
        setTruncated(file.truncated);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Falha ao abrir o arquivo",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectSlug, path, startEditing]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (loading || error || !showEditor) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
  }, [loading, error, showEditor, path]);

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const contentRef = useRef(content);
  contentRef.current = content;
  const forceReadOnlyRef = useRef(forceReadOnly);
  forceReadOnlyRef.current = forceReadOnly;
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const editingRef = useRef(editing);
  editingRef.current = editing;

  function requestClose() {
    if (dirtyRef.current) {
      const ok = window.confirm(
        "Há alterações não salvas. Descartar e fechar?",
      );
      if (!ok) return;
    }
    onClose();
  }

  async function save() {
    if (forceReadOnlyRef.current || savingRef.current || !editingRef.current) {
      return;
    }
    const next = contentRef.current;
    if (next === baselineRef.current) return;
    setSaving(true);
    setSaveError(null);
    setSavedFlash(false);
    try {
      await putProjectFile(projectSlug, path, next);
      setBaseline(next);
      onSaved?.();
      if (onShowDiff) {
        onShowDiff();
        return;
      }
      setEditing(false);
      setSavedFlash(true);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => {
        setSavedFlash(false);
      }, 1800);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Falha ao salvar o arquivo",
      );
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (editingRef.current && dirtyRef.current) {
          requestClose();
          return;
        }
        if (editingRef.current && !onShowDiff) {
          setEditing(false);
          setContent(baselineRef.current);
          return;
        }
        requestClose();
        return;
      }
      const isSave =
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "s";
      if (isSave) {
        event.preventDefault();
        void save();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers via refs
  }, [projectSlug, path, onClose, onShowDiff]);

  const lines = content.replace(/\r\n/g, "\n").split("\n");

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line/70 bg-surface/70 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="min-w-0">
          <p className="ui-eyebrow">
            {forceReadOnly
              ? "Arquivo do projeto"
              : showEditor
                ? dirty
                  ? "Editando · não salvo"
                  : "Editando"
                : "Arquivo completo"}
          </p>
          <p
            className="mt-0.5 truncate font-mono text-sm font-medium text-fg"
            title={path}
          >
            {path}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {savedFlash ? (
            <span className="text-[11px] text-success">Salvo</span>
          ) : null}
          {onShowDiff ? (
            <button
              type="button"
              onClick={() => {
                if (dirtyRef.current) {
                  const ok = window.confirm(
                    "Há alterações não salvas. Descartar e ver o diff?",
                  );
                  if (!ok) return;
                }
                onShowDiff();
              }}
              className="ui-btn ui-btn-sm shrink-0 border border-line bg-subtle text-fg hover:bg-[var(--glass-hover)]"
            >
              Diff
            </button>
          ) : null}
          {!forceReadOnly && !showEditor ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={loading || Boolean(error)}
              className="ui-btn ui-btn-primary ui-btn-sm shrink-0"
            >
              Editar
            </button>
          ) : null}
          {showEditor ? (
            <button
              type="button"
              onClick={() => void save()}
              disabled={!dirty || saving || loading || Boolean(error)}
              className="ui-btn ui-btn-primary ui-btn-sm shrink-0"
              title="Ctrl/Cmd+S"
            >
              {saving ? "Salvando…" : "Salvar"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={requestClose}
            className="ui-btn ui-btn-sm shrink-0 border border-line bg-subtle text-fg hover:bg-[var(--glass-hover)]"
          >
            Fechar
          </button>
        </div>
      </div>

      <div className="history-scroll min-h-0 flex-1 overflow-auto">
        {loading ? (
          <p className="px-6 py-10 text-sm text-fg-muted">Carregando arquivo…</p>
        ) : null}
        {error ? (
          <p className="mx-4 my-4 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger sm:mx-6">
            {error}
          </p>
        ) : null}
        {saveError ? (
          <p className="mx-4 my-3 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger sm:mx-6">
            {saveError}
          </p>
        ) : null}
        {truncated ? (
          <p className="mx-4 my-3 rounded-lg border border-line bg-subtle px-3 py-2 text-[12px] text-fg-muted sm:mx-6">
            Arquivo grande — aberto só para leitura (não dá para salvar um
            recorte parcial).
          </p>
        ) : null}
        {!loading && !error && !showEditor ? (
          <div className="font-mono text-[12px] leading-5">
            {content.length === 0 ? (
              <p className="px-6 py-10 text-sm text-fg-muted">Arquivo vazio.</p>
            ) : (
              lines.map((line, index) => (
                <div
                  key={`${index}-${line.slice(0, 24)}`}
                  className="grid grid-cols-[3.25rem_minmax(0,1fr)] whitespace-pre-wrap break-all text-fg/85"
                >
                  <span className="select-none border-r border-line/60 px-2 py-0.5 text-right text-[10px] tabular-nums text-fg/35">
                    {index + 1}
                  </span>
                  <span className="px-3 py-0.5">{line || " "}</span>
                </div>
              ))
            )}
          </div>
        ) : null}
        {!loading && !error && showEditor ? (
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(event) => {
              setContent(event.target.value);
              setSaveError(null);
              setSavedFlash(false);
            }}
            spellCheck={false}
            className="block h-full min-h-full w-full resize-none border-0 bg-transparent px-4 py-3 font-mono text-[12px] leading-5 text-fg/90 outline-none sm:px-6"
            aria-label={`Editar ${path}`}
          />
        ) : null}
      </div>
    </div>
  );
}
