import { useEffect, useRef, useState } from "react";
import { getProjectFile, putProjectFile } from "@/lib/api";
import { CodeEditor } from "./code-editor";

export function ProjectFileView({
  projectSlug,
  workSessionId = null,
  path,
  onClose,
  onShowDiff,
  onSaved,
  // Compat com abas/diff — editor já abre editável.
  startEditing: _startEditing = false,
  editEpoch: _editEpoch = 0,
  hidePathChrome = false,
  active = true,
  onDirtyChange,
  registerCloseHandler,
}: {
  projectSlug: string;
  /** Sessão cuja pasta (projeto ou cópia isolada) é lida e gravada. */
  workSessionId?: string | null;
  path: string;
  onClose: () => void;
  /** Volta para o diff da solicitação (quando aberto a partir do painel Arquivos). */
  onShowDiff?: () => void;
  /** Após gravar no disco — pai invalida painel/diff. */
  onSaved?: () => void;
  /** Compat: editor já abre editável; mantido pelo fluxo do diff/abas. */
  startEditing?: boolean;
  editEpoch?: number;
  /** Abas externas já mostram o path — omitir linha do arquivo no header. */
  hidePathChrome?: boolean;
  /** false = aba oculta — não captura atalhos. */
  active?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  /** Expõe o fechamento com confirmação de dirty (abas). */
  registerCloseHandler?: (close: (() => void) | null) => void;
}) {
  // Fora das deps: trocar entre sessões da mesma pasta não descarta a edição.
  // Quando a pasta muda, o pai remonta este componente pela `key`.
  const workSessionIdRef = useRef(workSessionId);
  workSessionIdRef.current = workSessionId;

  const [content, setContent] = useState<string>("");
  const [baseline, setBaseline] = useState<string>("");
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const savedTimerRef = useRef<number | undefined>(undefined);

  const dirty = !truncated && content !== baseline;
  const forceReadOnly = truncated;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSaveError(null);
    setSavedFlash(false);
    setContent("");
    setBaseline("");
    setTruncated(false);
    void getProjectFile(projectSlug, path, workSessionIdRef.current)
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
  }, [projectSlug, path]);

  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);

  const registerCloseHandlerRef = useRef(registerCloseHandler);
  registerCloseHandlerRef.current = registerCloseHandler;

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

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

  function requestClose() {
    if (dirtyRef.current) {
      const ok = window.confirm(
        "Há alterações não salvas. Descartar e fechar?",
      );
      if (!ok) return;
    }
    onClose();
  }

  useEffect(() => {
    const register = registerCloseHandlerRef.current;
    if (!register) return;
    register(requestClose);
    return () => register(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers via refs
  }, [path, onClose]);

  async function save() {
    if (forceReadOnlyRef.current || savingRef.current) {
      return;
    }
    const next = contentRef.current;
    if (next === baselineRef.current) return;
    setSaving(true);
    setSaveError(null);
    setSavedFlash(false);
    try {
      await putProjectFile(projectSlug, path, next, workSessionIdRef.current);
      setBaseline(next);
      onSaved?.();
      if (onShowDiff) {
        onShowDiff();
        return;
      }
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
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      const isSave =
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "s";
      if (!isSave) return;
      event.preventDefault();
      void save();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers via refs
  }, [projectSlug, path, onClose, onShowDiff, active]);

  const statusLabel = forceReadOnly
    ? "Somente leitura"
    : dirty
      ? "Editando · não salvo"
      : "Editor";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line/70 bg-surface/70 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="min-w-0">
          <p className="ui-eyebrow">{statusLabel}</p>
          {hidePathChrome ? null : (
            <p
              className="mt-0.5 truncate font-mono text-sm font-medium text-fg"
              title={path}
            >
              {path}
            </p>
          )}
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
          {!forceReadOnly ? (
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

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {loading ? (
          <p className="px-6 py-10 text-sm text-fg-muted">Carregando arquivo…</p>
        ) : null}
        {error ? (
          <p className="mx-4 my-4 rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger sm:mx-6">
            {error}
          </p>
        ) : null}
        {saveError ? (
          <p className="absolute top-2 right-2 left-2 z-10 mx-auto max-w-xl rounded-lg border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger sm:left-auto sm:right-4">
            {saveError}
          </p>
        ) : null}
        {truncated ? (
          <p className="absolute top-2 right-2 left-2 z-10 mx-auto max-w-xl rounded-lg border border-line bg-subtle/95 px-3 py-2 text-[12px] text-fg-muted backdrop-blur sm:left-auto sm:right-4">
            Arquivo grande — aberto só para leitura (não dá para salvar um
            recorte parcial).
          </p>
        ) : null}
        {!loading && !error ? (
          <CodeEditor
            path={path}
            value={content}
            readOnly={forceReadOnly}
            active={active}
            onChange={(next) => {
              setContent(next);
              setSaveError(null);
              setSavedFlash(false);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
