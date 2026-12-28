import {
  FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { EmbeddedTerminal } from "./embedded-terminal";
import {
  fetchUrlAttachment,
  getProjectFile,
  getProjectTree,
} from "@/lib/api";
import { canPickDirectory, pickDirectory } from "@/lib/pick-directory";
import { renderTextWithProjectFileLinks } from "@/lib/project-file-links";
import { UiSpinner } from "./loading-ui";
import {
  MentionMenu,
  filterProjectFiles,
  getMentionAtCaret,
  looksLikeUrlQuery,
  type MentionOption,
} from "./mention-menu";
import { ThinkingOrbs } from "./panel-thinking-orbs";

export type PendingAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  contentBase64: string;
  previewUrl: string | null;
  /** Origem amigável no chip (arquivo do projeto / URL). */
  sourceLabel?: string;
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

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function guessMimeFromPath(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "md":
    case "mdx":
      return "text/markdown";
    case "json":
      return "application/json";
    case "ts":
    case "tsx":
      return "text/typescript";
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "text/javascript";
    case "css":
      return "text/css";
    case "html":
    case "htm":
      return "text/html";
    case "py":
      return "text/x-python";
    case "yml":
    case "yaml":
      return "text/yaml";
    case "svg":
      return "image/svg+xml";
    default:
      return "text/plain";
  }
}

export type ComposerAsk = {
  /** Pergunta da mesa, exibida dentro do composer (acima do textarea). */
  message: string;
  /** Atalhos; o pai decide se preenche o campo ou resolve a ação. */
  hints?: string[];
};

type FloatingComposerProps = {
  /** Texto inicial / empurrado pelo pai (hint, reset). Digitar NÃO passa pelo pai. */
  value: string;
  /** Muda a cada empurrão do pai, mesmo com o mesmo texto (ex.: limpar). */
  valueRev?: number;
  /** Rascunho persistido ao desmontar (troca de superfície), nunca a cada tecla. */
  onChange: (value: string) => void;
  onSubmit: (payload: {
    text: string;
    attachments: PendingAttachment[];
  }) => void | Promise<void>;
  busy?: boolean;
  /** Projeto ocupado: avisa que o envio entra na fila. */
  queueHint?: string | null;
  placeholder?: string;
  /** Pergunta conversacional dentro do mesmo bloco do textarea. */
  ask?: ComposerAsk | null;
  onAskHint?: (hint: string) => void;
  /** Abre caminho de arquivo mencionado na pergunta (ex.: docs/foo.md). */
  onOpenProjectFile?: (path: string) => void;
  /** Projeto ativo — lista arquivos no menu @. */
  projectSlug?: string | null;
  /** Sessão cuja pasta (projeto ou cópia isolada) alimenta o menu @. */
  workSessionId?: string | null;
  /** `dock`: rodapé da lateral. `centered`: centralizado na mesa (Construir). */
  variant?: "dock" | "centered";
};

export function FloatingComposer({
  value: externalValue,
  valueRev = 0,
  onChange: persistDraft,
  onSubmit,
  busy = false,
  queueHint = null,
  placeholder,
  ask = null,
  onAskHint,
  onOpenProjectFile,
  projectSlug = null,
  workSessionId = null,
  variant = "dock",
}: FloatingComposerProps) {
  const fileInputId = useId();
  const [terminalOpen, setTerminalOpen] = useState(false);
  // O texto vive aqui: digitar re-renderiza só o composer, não a página inteira.
  const [value, setValue] = useState(externalValue);
  const onChange = setValue;
  const valueRef = useRef(value);
  valueRef.current = value;
  const persistDraftRef = useRef(persistDraft);
  persistDraftRef.current = persistDraft;
  const lastRevRef = useRef(valueRev);
  useEffect(() => {
    if (lastRevRef.current === valueRev) return;
    lastRevRef.current = valueRev;
    setValue(externalValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só empurrões novos do pai
  }, [valueRev]);
  useEffect(() => {
    return () => {
      persistDraftRef.current(valueRef.current);
    };
  }, []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [attaching, setAttaching] = useState(false);

  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionStart, setMentionStart] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [projectFiles, setProjectFiles] = useState<string[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [webPrompt, setWebPrompt] = useState(false);
  const [webUrl, setWebUrl] = useState("");
  const treeLoadedFor = useRef<string | null>(null);
  const recentKey = `desk.recentMentions.${projectSlug ?? ""}`;
  const [recentPaths, setRecentPaths] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(recentKey);
      setRecentPaths(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      setRecentPaths([]);
    }
  }, [recentKey]);
  function rememberRecent(path: string) {
    const next = [path, ...recentPaths.filter((p) => p !== path)].slice(0, 5);
    setRecentPaths(next);
    try {
      localStorage.setItem(recentKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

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

  useEffect(() => {
    treeLoadedFor.current = null;
    setProjectFiles([]);
    setTreeError(null);
  }, [projectSlug, workSessionId]);

  async function ensureProjectTree() {
    const slug = projectSlug?.trim() || null;
    if (!slug) {
      setProjectFiles([]);
      setTreeError("Selecione um projeto para listar arquivos.");
      return;
    }
    if (treeLoadedFor.current === slug) return;
    setTreeLoading(true);
    setTreeError(null);
    try {
      const tree = await getProjectTree(slug, workSessionId);
      setProjectFiles(tree.files);
      treeLoadedFor.current = slug;
    } catch (err) {
      setProjectFiles([]);
      setTreeError(
        err instanceof Error ? err.message : "Falha ao listar arquivos",
      );
    } finally {
      setTreeLoading(false);
    }
  }

  function closeMention() {
    setMentionOpen(false);
    setMentionQuery("");
    setMentionIndex(0);
    setWebPrompt(false);
    setWebUrl("");
  }

  function syncMentionFromCaret(nextValue: string, caret: number) {
    const hit = getMentionAtCaret(nextValue, caret);
    if (!hit) {
      closeMention();
      return;
    }
    setMentionOpen(true);
    setMentionStart(hit.start);
    setMentionQuery(hit.query);
    setMentionIndex(0);
    setWebPrompt(false);
    void ensureProjectTree();
  }

  const mentionOptions: MentionOption[] = useMemo(() => {
    const options: MentionOption[] = [];
    const q = mentionQuery.trim();

    options.push({
      id: "web",
      kind: "web",
      label: looksLikeUrlQuery(q) ? "Anexar este link" : "Link da web…",
      detail: looksLikeUrlQuery(q)
        ? q.startsWith("http")
          ? q
          : `https://${q}`
        : "Baixa a página ou arquivo e anexa",
    });
    options[0].section = "Web";
    if (canPickDirectory()) {
      options.push({
        id: "open-dir",
        kind: "upload",
        label: "Abrir diretório…",
        detail: "Escolher uma pasta do computador",
        section: "Web",
      });
    }

    if (!projectSlug?.trim()) {
      return options;
    }

    const fileSet = new Set(projectFiles);
    const seen = new Set<string>();
    const pushFile = (path: string, section: string) => {
      if (seen.has(path)) return;
      seen.add(path);
      options.push({
        id: `file:${path}`,
        kind: "file",
        path,
        label: path.split("/").pop() || path,
        detail: path,
        section,
      });
    };

    if (!q) {
      for (const path of recentPaths.filter((p) => fileSet.has(p)).slice(0, 5)) {
        pushFile(path, "Recentes");
      }
    }

    const dirs = new Set<string>();
    for (const f of projectFiles) {
      const parts = f.split("/");
      for (let i = 1; i < parts.length; i++) {
        dirs.add(parts.slice(0, i).join("/"));
      }
    }
    const dirList = filterProjectFiles(
      [...dirs].filter((d) => q || !d.includes("/")),
      q,
      q ? 5 : 6,
    );
    for (const dir of dirList) {
      options.push({
        id: `dir:${dir}`,
        kind: "dir",
        path: dir,
        label: dir.split("/").pop() || dir,
        detail: dir,
        section: "Diretórios",
      });
    }

    if (q) {
      for (const path of filterProjectFiles(projectFiles, q, 8)) {
        pushFile(path, "Arquivos");
      }
    }
    return options;
  }, [mentionQuery, projectFiles, projectSlug, recentPaths]);

  useEffect(() => {
    if (mentionIndex >= mentionOptions.length) {
      setMentionIndex(Math.max(0, mentionOptions.length - 1));
    }
  }, [mentionIndex, mentionOptions.length]);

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
    setAttaching(true);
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
    } finally {
      setAttaching(false);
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

  function replaceMentionWith(insertion: string) {
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, mentionStart);
    const after = value.slice(caret);
    const next = `${before}${insertion}${after}`;
    onChange(next);
    closeMention();
    requestAnimationFrame(() => {
      const node = textareaRef.current;
      if (!node) return;
      const pos = before.length + insertion.length;
      node.focus();
      node.setSelectionRange(pos, pos);
    });
  }

  async function attachProjectFile(filePath: string) {
    const slug = projectSlug?.trim();
    if (!slug) {
      setAttachError("Selecione um projeto.");
      return;
    }
    setAttachError(null);
    const room = MAX_FILES - attachments.length;
    if (room <= 0) {
      setAttachError(`No máximo ${MAX_FILES} anexos.`);
      replaceMentionWith(`@${filePath} `);
      return;
    }

    setAttaching(true);
    try {
      const file = await getProjectFile(slug, filePath, workSessionId);
      const contentBase64 = utf8ToBase64(file.content);
      const name = filePath.split("/").pop() || filePath;
      setAttachments((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          name,
          mimeType: guessMimeFromPath(filePath),
          size: file.size,
          contentBase64,
          previewUrl: null,
          sourceLabel: filePath,
        },
      ]);
      replaceMentionWith(`@${filePath} `);
    } catch (err) {
      // Binário / erro de leitura: ainda menciona o caminho no texto.
      replaceMentionWith(`@${filePath} `);
      setAttachError(
        err instanceof Error
          ? `${err.message} — caminho mencionado no texto.`
          : "Não deu para anexar; caminho mencionado.",
      );
    } finally {
      setAttaching(false);
    }
  }

  async function attachWebUrl(rawUrl: string) {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setAttachError("Informe uma URL.");
      return;
    }
    const url = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    setAttachError(null);
    const room = MAX_FILES - attachments.length;
    if (room <= 0) {
      setAttachError(`No máximo ${MAX_FILES} anexos.`);
      return;
    }
    setAttaching(true);
    try {
      const fetched = await fetchUrlAttachment(url);
      setAttachments((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          name: fetched.name,
          mimeType: fetched.mimeType || "application/octet-stream",
          size: fetched.size,
          contentBase64: fetched.contentBase64,
          previewUrl: null,
          sourceLabel: fetched.url,
        },
      ]);
      replaceMentionWith(`@${fetched.url} `);
      setWebPrompt(false);
      setWebUrl("");
    } catch (err) {
      setAttachError(
        err instanceof Error ? err.message : "Falha ao baixar a URL",
      );
    } finally {
      setAttaching(false);
    }
  }

  function onSelectMention(option: MentionOption) {
    if (option.kind === "upload") {
      void (async () => {
        const picked = await pickDirectory();
        if (picked) {
          replaceMentionWith(`@${picked.path} `);
        } else {
          closeMention();
        }
      })();
      return;
    }
    if (option.kind === "dir") {
      replaceMentionWith(`@${option.path}/ `);
      return;
    }
    if (option.kind === "web") {
      const q = mentionQuery.trim();
      if (looksLikeUrlQuery(q)) {
        void attachWebUrl(q);
        return;
      }
      setWebPrompt(true);
      setWebUrl("");
      return;
    }
    rememberRecent(option.path);
    void attachProjectFile(option.path);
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
    closeMention();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (mentionOpen && !webPrompt) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMention();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIndex((i) =>
          mentionOptions.length === 0
            ? 0
            : (i + 1) % mentionOptions.length,
        );
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIndex((i) =>
          mentionOptions.length === 0
            ? 0
            : (i - 1 + mentionOptions.length) % mentionOptions.length,
        );
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        const option = mentionOptions[mentionIndex];
        if (option) {
          e.preventDefault();
          onSelectMention(option);
          return;
        }
      }
      if (e.key === "Tab") {
        const option = mentionOptions[mentionIndex];
        if (option) {
          e.preventDefault();
          onSelectMention(option);
          return;
        }
      }
    }

    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    void handleSubmit();
  }

  function onTextChange(e: ChangeEvent<HTMLTextAreaElement>) {
    const next = e.target.value;
    onChange(next);
    syncMentionFromCaret(next, e.target.selectionStart ?? next.length);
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

  function filesFromClipboard(data: DataTransfer | null): File[] {
    if (!data) return [];
    const collected: File[] = [];
    const seen = new Set<string>();

    for (const item of Array.from(data.items ?? [])) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (!file) continue;
      const key = `${file.name}:${file.size}:${file.type}:${file.lastModified}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(file);
    }

    for (const file of Array.from(data.files ?? [])) {
      const key = `${file.name}:${file.size}:${file.type}:${file.lastModified}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(file);
    }

    return collected.map((file, index) => {
      const generic =
        !file.name ||
        file.name === "image.png" ||
        file.name === "blob" ||
        file.name === "untitled";
      if (!generic) return file;
      const ext =
        (file.type.split("/")[1] || "png").replace("jpeg", "jpg") || "png";
      return new File([file], `clipboard-${Date.now()}-${index + 1}.${ext}`, {
        type: file.type || "image/png",
        lastModified: file.lastModified || Date.now(),
      });
    });
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (busy || attaching) return;
    const files = filesFromClipboard(e.clipboardData);
    if (files.length === 0) return;
    // Só intercepta o paste quando há arquivo/imagem; texto segue normal
    e.preventDefault();
    void addFiles(files);
  }

  const canSend =
    !busy &&
    !attaching &&
    (value.trim().length > 0 || attachments.length > 0);

  const sendLabel = busy
    ? "Trabalhando…"
    : queueHint && !ask?.message
      ? "Enviar para a fila"
      : "Enviar solicitação";

  const shellClass =
    variant === "centered"
      ? "shrink-0 py-3 pl-8 pr-20 sm:px-12 lg:px-16"
      : "shrink-0 border-t border-line/60 bg-sidebar/80 px-3 py-3 backdrop-blur-xl sm:px-4";

  if (terminalOpen) {
    return (
      <div className={shellClass}>
        <div className={variant === "centered" ? "mx-auto w-full max-w-3xl" : "w-full"}>
          <EmbeddedTerminal onClose={() => setTerminalOpen(false)} />
        </div>
      </div>
    );
  }

  return (
    <div className={shellClass}>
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
        className={variant === "centered" ? "mx-auto w-full max-w-3xl" : "w-full"}
      >
        <div
          className={`ui-card relative overflow-visible text-fg transition focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_16%,transparent)] ${
            dragging ? "border-accent ring-1 ring-accent/35" : ""
          }`}
        >
          <MentionMenu
            open={mentionOpen && !webPrompt}
            query={mentionQuery}
            options={mentionOptions}
            loading={treeLoading}
            emptyHint={
              treeError ??
              (projectSlug
                ? "Nenhum arquivo encontrado."
                : "Sem projeto — use link da web ou anexar do computador.")
            }
            activeIndex={mentionIndex}
            onActiveIndexChange={setMentionIndex}
            onSelect={onSelectMention}
            onClose={closeMention}
          />

          {webPrompt ? (
            <div className="absolute bottom-[calc(100%-0.25rem)] left-2 right-2 z-30 rounded-xl border border-line bg-surface p-3 shadow-card sm:left-3 sm:right-auto sm:w-[min(100%,22rem)]">
              <p className="text-[11px] font-medium text-fg">Link da web</p>
              <p className="mt-0.5 text-[11px] text-fg-muted">
                Cole uma URL pública para anexar o conteúdo.
              </p>
              <input
                type="url"
                autoFocus
                value={webUrl}
                disabled={attaching}
                onChange={(e) => setWebUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setWebPrompt(false);
                    return;
                  }
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void attachWebUrl(webUrl);
                  }
                }}
                placeholder="https://…"
                className="mt-2 w-full rounded-lg border border-line bg-transparent px-2.5 py-1.5 text-sm text-fg outline-none placeholder:text-fg/35 focus:border-accent"
              />
              <div className="mt-2 flex justify-end gap-1.5">
                <button
                  type="button"
                  disabled={attaching}
                  onClick={() => setWebPrompt(false)}
                  className="rounded-lg px-2.5 py-1 text-[12px] text-fg-muted hover:bg-subtle hover:text-fg"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={attaching || !webUrl.trim()}
                  onClick={() => void attachWebUrl(webUrl)}
                  className="rounded-lg bg-fg px-2.5 py-1 text-[12px] text-on-fg disabled:opacity-40"
                >
                  {attaching ? "Baixando…" : "Anexar"}
                </button>
              </div>
            </div>
          ) : null}

          {ask?.message ? (
            <div className="border-b border-line px-3 pt-3 pb-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-fg-muted">
                Mesa
              </p>
              <p
                role="status"
                className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-fg"
              >
                {onOpenProjectFile
                  ? renderTextWithProjectFileLinks(
                      ask.message,
                      onOpenProjectFile,
                    )
                  : ask.message}
              </p>
              {ask.hints && ask.hints.length > 0 ? (
                <ul
                  className="mt-2.5 flex flex-wrap gap-1.5"
                  aria-label="Respostas rápidas"
                >
                  {ask.hints.map((hint) => (
                    <li key={hint}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (onAskHint) onAskHint(hint);
                          else onChange(hint);
                          textareaRef.current?.focus();
                        }}
                        className="rounded-full border border-line bg-transparent px-2.5 py-1 text-left text-[12px] leading-snug text-fg-muted transition-[color,border-color,background-color] hover:border-line-strong hover:bg-subtle hover:text-fg disabled:opacity-50"
                      >
                        {hint}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {queueHint && !ask?.message ? (
            <p
              role="status"
              className="border-b border-line px-3 py-2 text-[12px] leading-snug text-fg-muted"
            >
              {queueHint}
            </p>
          ) : null}

          {attachments.length > 0 ? (
            <ul className="flex flex-wrap gap-2 border-b border-line px-3 pt-3 pb-2">
              {attachments.map((item) => (
                <li
                  key={item.id}
                  className="group relative flex max-w-[14rem] items-center gap-2 rounded-lg border border-line bg-subtle px-2 py-1.5"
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
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-fg/8 text-[10px] font-semibold uppercase tracking-wide text-fg-muted"
                    >
                      {item.name.split(".").pop()?.slice(0, 3) || "file"}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-medium leading-tight text-fg">
                      {item.name}
                    </span>
                    <span className="block truncate text-[10px] text-fg-muted">
                      {item.sourceLabel
                        ? item.sourceLabel
                        : formatSize(item.size)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(item.id)}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface text-xs text-fg-muted opacity-0 transition group-hover:opacity-100 hover:border-fg/35 hover:text-fg"
                    aria-label={`Remover ${item.name}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <label htmlFor="floating-utterance" className="sr-only">
            {ask?.message ? "Resposta" : "Enviar uma mensagem"}
          </label>
          <textarea
            id="floating-utterance"
            ref={textareaRef}
            value={value}
            disabled={busy}
            onChange={onTextChange}
            onKeyDown={onKeyDown}
            onClick={(e) =>
              syncMentionFromCaret(
                e.currentTarget.value,
                e.currentTarget.selectionStart ?? 0,
              )
            }
            onKeyUp={(e) => {
              if (
                e.key === "ArrowLeft" ||
                e.key === "ArrowRight" ||
                e.key === "Home" ||
                e.key === "End"
              ) {
                syncMentionFromCaret(
                  e.currentTarget.value,
                  e.currentTarget.selectionStart ?? 0,
                );
              }
            }}
            onPaste={onPaste}
            rows={1}
            title="Digite @ para mencionar arquivo ou link · Cole imagem (Ctrl+V) · Arraste arquivos"
            placeholder={
              placeholder ??
              (ask?.message
                ? "Sua resposta…"
                : "Enviar uma mensagem… (@ arquivo ou link)")
            }
            className="ask-composer-input block w-full resize-none overflow-y-auto bg-transparent px-3 pt-3 pb-2 text-sm leading-relaxed text-fg outline-none placeholder:text-fg/35 disabled:opacity-55"
          />

          <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-0.5">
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
                disabled={busy || attaching || attachments.length >= MAX_FILES}
                onClick={() => fileInputRef.current?.click()}
                title="Anexar arquivos ou imagens"
                aria-label={
                  attaching
                    ? "Lendo anexos…"
                    : "Anexar arquivos ou imagens"
                }
                className="flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-40"
              >
                {attaching ? <UiSpinner className="h-4 w-4" label="" /> : <PlusIcon />}
              </button>
              <button
                type="button"
                disabled={busy || attaching}
                onClick={() => {
                  const el = textareaRef.current;
                  if (!el) return;
                  const start = el.selectionStart ?? value.length;
                  const end = el.selectionEnd ?? start;
                  const next = `${value.slice(0, start)}@${value.slice(end)}`;
                  onChange(next);
                  requestAnimationFrame(() => {
                    const node = textareaRef.current;
                    if (!node) return;
                    const pos = start + 1;
                    node.focus();
                    node.setSelectionRange(pos, pos);
                    syncMentionFromCaret(next, pos);
                  });
                }}
                title="Mencionar arquivo ou link (@)"
                aria-label="Mencionar arquivo ou link"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg disabled:opacity-40"
              >
                <AtIcon />
              </button>
              <button
                type="button"
                onClick={() => setTerminalOpen(true)}
                title="Abrir terminal"
                aria-label="Abrir terminal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg"
              >
                <TerminalGlyph />
              </button>
              <span
                title="Ações de alto impacto pedem confirmação antes de executar"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted"
              >
                <ShieldIcon />
                <span className="sr-only">
                  Confirmação obrigatória em ações de alto impacto
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="submit"
                disabled={!canSend}
                title={sendLabel}
                aria-label={sendLabel}
                aria-busy={busy || undefined}
                className={`flex items-center justify-center overflow-hidden rounded-lg shadow-card transition disabled:cursor-default ${
                  busy
                    ? "h-9 w-9 bg-surface text-white opacity-100 hover:bg-[var(--glass-hover)]"
                    : "h-8 w-8 bg-fg text-on-fg hover:bg-fg/85 disabled:opacity-30"
                }`}
              >
                {busy ? (
                  <ThinkingOrbs
                    state="thinking"
                    size={34}
                    tone="current"
                    interactive={false}
                    label="Pensando"
                    className="text-white"
                  />
                ) : (
                  <SendIcon />
                )}
              </button>
            </div>
          </div>
        </div>

        {attachError ? (
          <p role="alert" className="mt-2 text-[11px] text-danger">
            {attachError}
          </p>
        ) : null}
      </form>
    </div>
  );
}

function TerminalGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="1.75" />
      <path d="M7 10l3 2-3 2M12 14h5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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

function AtIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M16.5 12a4.5 4.5 0 1 1-1.3-3.15"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M12 20a8 8 0 1 1 7.5-5.2V12"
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
