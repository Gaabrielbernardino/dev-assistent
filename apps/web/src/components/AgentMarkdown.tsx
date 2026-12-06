"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Extrai texto legível do markdown para previews curtos. */
export function markdownPlainText(source: string, maxLen = 160): string {
  const text = source
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\|.*\|$/gm, " ")
    .replace(/^\s*\|?[\s:-]+\|?\s*$/gm, " ")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~>`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

type Props = {
  content: string;
  className?: string;
  compact?: boolean;
};

export function AgentMarkdown({ content, className = "", compact }: Props) {
  return (
    <div
      className={`agent-md text-[var(--ink)] ${compact ? "agent-md--compact" : ""} ${className}`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}