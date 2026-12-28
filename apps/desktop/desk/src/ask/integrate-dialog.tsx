import { useEffect, useState } from "react";
import {
  getWorktreeIntegration,
  integrateWorktree,
  type WorktreeIntegration,
} from "@/lib/api";

export type IntegrateDialogProps = {
  sessionId: string;
  title: string;
  onClose: () => void;
  onIntegrated: () => void;
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Falha ao integrar a cópia";
}

/** Mostra o que o merge traria e só integra depois da confirmação. */
export function IntegrateDialog({
  sessionId,
  title,
  onClose,
  onIntegrated,
}: IntegrateDialogProps) {
  const [preview, setPreview] = useState<WorktreeIntegration | null>(null);
  const [message, setMessage] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    getWorktreeIntegration(sessionId)
      .then((result) => {
        if (!stale) setPreview(result);
      })
      .catch((err) => {
        if (!stale) setError(errorText(err));
      });
    return () => {
      stale = true;
    };
  }, [sessionId]);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const result = await integrateWorktree(sessionId, message);
      setDone(
        `${result.files} arquivo(s) integrados na branch ${result.targetBranch}. Nada foi enviado (push).`,
      );
      onIntegrated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const ready = Boolean(preview && preview.blockers.length === 0);

  return (
    <div
      className="ui-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Integrar a cópia de ${title}`}
        className="ui-dialog w-full max-w-lg"
      >
        <div className="max-h-[70vh] space-y-2 overflow-y-auto p-5 text-sm text-fg-muted">
          <h2 className="text-base font-semibold tracking-tight text-fg">
            Integrar a cópia de “{title}”
          </h2>
          {done ? <p className="text-fg">{done}</p> : null}
          {!done && !preview && !error ? <p>Conferindo a cópia…</p> : null}
          {!done && preview ? (
            <>
              <p>
                Merge de <code>{preview.branch}</code> em{" "}
                <code>{preview.targetBranch ?? "—"}</code>.
              </p>
              {preview.baseBranch &&
              preview.baseBranch !== preview.targetBranch ? (
                <p className="text-warning">
                  A cópia partiu de {preview.baseBranch}, mas o projeto está em
                  outra branch.
                </p>
              ) : null}
              {preview.blockers.map((blocker) => (
                <p key={blocker} className="text-danger">
                  {blocker}
                </p>
              ))}
              {preview.conflicts.length > 0 ? (
                <ul className="font-mono text-xs text-danger">
                  {preview.conflicts.map((file) => (
                    <li key={file}>{file}</li>
                  ))}
                </ul>
              ) : null}
              {preview.files.length > 0 ? (
                <>
                  <p>{preview.files.length} arquivo(s) entram no projeto:</p>
                  <ul className="max-h-40 overflow-auto font-mono text-xs">
                    {preview.files.map((file) => (
                      <li key={file}>{file}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {ready ? (
                <label className="block">
                  {preview.uncommitted > 0
                    ? `Mensagem do commit (${preview.uncommitted} arquivo(s) ainda sem commit)`
                    : "Mensagem do merge"}
                  <input
                    value={message}
                    disabled={busy}
                    onChange={(event) => setMessage(event.target.value)}
                    className="mt-1 w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-fg outline-none focus:border-accent"
                  />
                </label>
              ) : null}
            </>
          ) : null}
          {error ? <p className="text-danger">{error}</p> : null}
        </div>
        <div className="ui-dialog-footer">
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={onClose}
            className="ui-btn ui-btn-secondary ui-btn-sm"
          >
            {done ? "Fechar" : "Cancelar"}
          </button>
          {done ? null : (
            <button
              type="button"
              disabled={busy || !ready || !message.trim()}
              onClick={() => void confirm()}
              className="ui-btn ui-btn-primary ui-btn-sm"
            >
              {busy ? "Integrando…" : "Integrar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
