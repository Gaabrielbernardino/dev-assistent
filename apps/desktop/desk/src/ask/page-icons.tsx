import type { ReactNode } from "react";
import type { AgentBackendId } from "@/lib/api";

export function providerLabel(id: AgentBackendId): string {
  switch (id) {
    case "claude-code":
      return "Claude Code";
    case "antigravity":
      return "Antigravity";
    case "codex":
      return "Codex";
    case "ollama":
      return "Ollama";
    default:
      return "Cursor";
  }
}

export function DetailItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-1 truncate font-medium text-fg">{children}</dd>
    </div>
  );
}

export function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function PlusIcon() {
  return (
    <Glyph>
      <path d="M8 3.5v9M3.5 8h9" />
    </Glyph>
  );
}

/** Ramificação: sessão que trabalha numa cópia isolada. */
export function IsolatedIcon() {
  return (
    <Glyph>
      <circle cx="4.5" cy="3.5" r="1.5" />
      <circle cx="4.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="8" r="1.5" />
      <path d="M4.5 5v6M4.5 8H10" />
    </Glyph>
  );
}

export function CloseIcon() {
  return (
    <Glyph>
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </Glyph>
  );
}

export function RetryIcon() {
  return (
    <Glyph>
      <path d="M3 8a5 5 0 0 1 8.9-3.1M13 3v3.2H9.8" />
      <path d="M13 8a5 5 0 0 1-8.9 3.1M3 13v-3.2h3.2" />
    </Glyph>
  );
}

export function UndoIcon() {
  return (
    <Glyph>
      <path d="M3.5 7.5H11a3 3 0 0 1 0 6H8" />
      <path d="M6 4.5 3.5 7.5 6 10.5" />
    </Glyph>
  );
}

export function InfoIcon() {
  return (
    <span className="mt-[3px] inline-flex">
      <Glyph>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 7.3v3.6M8 5.2v.05" />
      </Glyph>
    </span>
  );
}

export function PaperclipIcon() {
  return (
    <Glyph>
      <path d="M12.5 7.5 8 12a3 3 0 0 1-4.2-4.2l4.6-4.6a2 2 0 0 1 2.8 2.8L6.6 10.6a1 1 0 0 1-1.4-1.4L9.3 5" />
    </Glyph>
  );
}

export function InboxIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      <path d="M2 9.5 3.8 3.5h8.4L14 9.5v3H2v-3Z" />
      <path d="M2 9.5h3.5l.8 1.5h3.4l.8-1.5H14" />
    </svg>
  );
}

export function CopyIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <rect x="5.5" y="5.5" width="7" height="7" rx="1.2" />
      <path d="M10.5 5.5V4.2A1.2 1.2 0 0 0 9.3 3H4.2A1.2 1.2 0 0 0 3 4.2v5.1A1.2 1.2 0 0 0 4.2 10.5H5.5" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M3.5 8.2 6.4 11l6.1-6.5" />
    </svg>
  );
}
