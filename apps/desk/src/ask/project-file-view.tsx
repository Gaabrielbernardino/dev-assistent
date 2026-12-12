import { useEffect, useState } from "react";
import { getProjectFile } from "@/lib/api";

export function ProjectFileView({
  projectSlug,
  path,
  onClose,
}: {
  projectSlug: string;
  path: string;
  onClose: () => void;
}) {
  const [content, setContent] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setContent(null);
    void getProjectFile(projectSlug, path)
      .then((file) => {
        if (cancelled) return;
        setContent(file.content);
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

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const lines = content?.replace(/\r\n/g, "\n").split("\n") ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line/70 bg-surface/70 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="min-w-0">
          <p className="ui-eyebrow">Arquivo do projeto</p>
          <p
            className="mt-0.5 truncate font-mono text-sm font-medium text-fg"
            title={path}
          >
            {path}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ui-btn ui-btn-sm shrink-0 border border-line bg-subtle text-fg hover:bg-[var(--glass-hover)]"
        >
          Fechar
        </button>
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
        {!loading && !error && content !== null ? (
          <div className="font-mono text-[12px] leading-5">
            {lines.length === 0 ? (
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
            {truncated ? (
              <p className="border-t border-line px-3 py-2 text-[11px] text-fg-muted">
                … truncado (arquivo grande)
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
