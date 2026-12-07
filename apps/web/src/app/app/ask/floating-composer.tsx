"use client";

import {
  FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";

export type PendingAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  contentBase64: string;
  previewUrl: string | null;
};

const MAX_FILES = 8;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsAttachment(file: File): Promise<PendingAttachment> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_FILE_BYTES) {
      reject(
        new Error(
          `${file.name} passa de ${MAX_FILE_BYTES / (1024 * 1024)} MB.`,
        ),
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const contentBase64 = result.includes(",")
        ? result.slice(result.indexOf(",") + 1)
        : result;
      const isImage = file.type.startsWith("image/");
      resolve({
        id: crypto.randomUUID(),
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
        contentBase64,
        previewUrl: isImage ? URL.createObjectURL(file) : null,
      });
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error(`Falha ao ler ${file.name}`));
    reader.readAsDataURL(file);
  });
}

type FloatingComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (payload: {
    text: string;
    attachments: PendingAttachment[];
  }) => void | Promise<void>;
  busy?: boolean;
  listening?: boolean;
  canUseVoice?: boolean;
  onMicToggle?: () => void;
  showFallbackHint?: boolean;
  contextBits?: string[];
};

export function FloatingComposer({
  value,
  onChange,
  onSubmit,
  busy = false,
  listening = false,
  canUseVoice = false,
  onMicToggle,
  showFallbackHint = false,
  contextBits = [],
}: FloatingComposerProps) {
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    return () => {
      for (const item of attachments) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revoke on unmount only
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  async function addFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    setAttachError(null);
    const room = MAX_FILES - attachments.length;
    if (room <= 0) {
      setAttachError(`No máximo ${MAX_FILES} anexos.`);
      return;
    }
    const slice = list.slice(0, room);
    try {
      const next = await Promise.all(slice.map(readFileAsAttachment));
      setAttachments((prev) => [...prev, ...next]);
      if (list.length > room) {
        setAttachError(`Só cabem mais ${room}; o restante foi ignorado.`);
      }
    } catch (err) {
      setAttachError(
        err instanceof Error ? err.message : "Falha ao anexar arquivo",
      );
    }
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  }

  function clearAttachments() {
    setAttachments((prev) => {
      for (const item of prev) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
  }

  async function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
    const text = value.trim();
    if (busy) return;
    if (!text && attachments.length === 0) return;
    const payload = { text, attachments: [...attachments] };
    await onSubmit(payload);
    clearAttachments();
    setAttachError(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    void handleSubmit();
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (files) void addFiles(files);
    e.target.value = "";
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) void addFiles(e.dataTransfer.files);
  }

  const canSend = !busy && (value.trim().length > 0 || attachments.length > 0);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-5 pt-10">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setDragging(false);
        }}
        onDrop={onDrop}
        className="pointer-events-auto w-full max-w-[42rem] animate-[composer-rise_420ms_cubic-bezier(0.16,1,0.3,1)_both]"
      >
        <div
          className={`overflow-hidden rounded-2xl border bg-[#1e1e1e] text-[#ececec] shadow-[0_24px_60px_-28px_rgba(0,0,0,0.55)] transition ${
            dragging
              ? "border-[#7dd3c7] ring-1 ring-[#7dd3c7]/40"
              : "border-[#2c2c2c]"
          }`}
        >
          {attachments.length > 0 ? (
            <ul className="flex flex-wrap gap-2 border-b border-[#2c2c2c] px-3 pt-3 pb-2">
              {attachments.map((item) => (
                <li
                  key={item.id}
                  className="group relative flex max-w-[11rem] items-center gap-2 rounded-lg bg-[#2a2a2a] px-2 py-1.5"
                >
                  {item.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.previewUrl}
                      alt=""
                      className="h-8 w-8 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#3a3a3a] text-[10px] font-semibold uppercase tracking-wide text-[#b0b0b0]"
                    >
                      {item.name.split(".").pop()?.slice(0, 3) || "file"}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-medium leading-tight">
                      {item.name}
                    </span>
                    <span className="block text-[10px] text-[#8a8a8a]">
                      {formatSize(item.size)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(item.id)}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#3a3a3a] text-xs text-[#ddd] opacity-0 transition group-hover:opacity-100 hover:bg-[#4a4a4a]"
                    aria-label={`Remover ${item.name}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <label htmlFor="floating-utterance" className="sr-only">
            Enviar uma mensagem
          </label>
          <textarea
            id="floating-utterance"
            ref={textareaRef}
            value={value}
            disabled={busy}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder={
              showFallbackHint
                ? "Enviar uma mensagem… (mic indisponível)"
                : "Enviar uma mensagem..."
            }
            className="ask-composer-input block w-full resize-none overflow-y-auto bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-relaxed text-[#f2f2f2] outline-none placeholder:text-[#8a8a8a] disabled:opacity-55"
          />

          <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
            <div className="flex items-center gap-0.5">
              <input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                multiple
                className="sr-only"
                accept="image/*,.pdf,.txt,.md,.json,.csv,.xml,.yaml,.yml,.ts,.tsx,.js,.jsx,.py,.go,.rs,.java,.kt,.swift,.css,.html,.svg,.zip,.webp,.png,.jpg,.jpeg,.gif,.doc,.docx"
                onChange={onFileChange}
              />
              <button
                type="button"
                disabled={busy || attachments.length >= MAX_FILES}
                onClick={() => fileInputRef.current?.click()}
                title="Anexar arquivos ou imagens"
                aria-label="Anexar arquivos ou imagens"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#b0b0b0] transition hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <PlusIcon />
              </button>
              <span
                title="Ações de alto impacto pedem confirmação antes de executar"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8a8a8a]"
              >
                <ShieldIcon />
                <span className="sr-only">
                  Confirmação obrigatória em ações de alto impacto
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1">
              {canUseVoice ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onMicToggle}
                  aria-pressed={listening}
                  title={listening ? "Parar microfone" : "Falar"}
                  aria-label={listening ? "Parar microfone" : "Falar"}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition disabled:opacity-40 ${
                    listening
                      ? "bg-[#c23b3b]/25 text-[#ff8f8f]"
                      : "text-[#b0b0b0] hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <MicIcon />
                </button>
              ) : null}
              <button
                type="submit"
                disabled={!canSend}
                title="Enviar pedido"
                aria-label="Enviar pedido"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#3a3a3a] text-white transition hover:bg-[#4a4a4a] disabled:cursor-default disabled:opacity-35"
              >
                <SendIcon />
              </button>
            </div>
          </div>
        </div>

        {(attachError || contextBits.length > 0) && (
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-1 text-[11px] text-[#5a5a56]">
            {attachError ? (
              <p role="alert" className="text-[#8a1c14]">
                {attachError}
              </p>
            ) : null}
            {contextBits.map((bit) => (
              <span key={bit} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="inline-block h-1 w-1 rounded-full bg-[#111]/25"
                />
                {bit}
              </span>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}

function PlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 5v14M5 12h14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3l8 3.5v5.2c0 4.4-2.9 8.3-8 9.8-5.1-1.5-8-5.4-8-9.8V6.5L12 3z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M12 8.5v4.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="12" cy="15.5" r="0.9" fill="currentColor" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect
        x="9"
        y="3"
        width="6"
        height="11"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 19V5M12 5l-5.5 5.5M12 5l5.5 5.5"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
