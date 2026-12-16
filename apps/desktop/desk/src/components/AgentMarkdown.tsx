import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  linkifyProjectPathsInMarkdown,
  looksLikeProjectFilePath,
  normalizeProjectFilePath,
} from "@/lib/project-file-links";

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
  onOpenProjectFile?: (path: string) => void;
};

export const AgentMarkdown = memo(function AgentMarkdown({
  content,
  className = "",
  compact,
  onOpenProjectFile,
}: Props) {
  const linked = onOpenProjectFile
    ? linkifyProjectPathsInMarkdown(content)
    : content;

  return (
    <div
      className={`agent-md text-fg ${compact ? "agent-md--compact" : ""} ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith("project-file:") && onOpenProjectFile) {
              const path = normalizeProjectFilePath(
                href.slice("project-file:".length),
              );
              return (
                <button
                  type="button"
                  onClick={() => onOpenProjectFile(path)}
                  className="inline rounded-sm border-b border-accent/50 font-mono text-[0.95em] text-accent transition-colors hover:border-accent hover:bg-accent-soft/40"
                  title={`Abrir ${path}`}
                >
                  {children}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          code: ({ className: codeClass, children, ...props }) => {
            const text = String(children).replace(/\n$/, "");
            const inline = !codeClass;
            if (
              inline &&
              onOpenProjectFile &&
              looksLikeProjectFilePath(text)
            ) {
              const path = normalizeProjectFilePath(text);
              return (
                <button
                  type="button"
                  onClick={() => onOpenProjectFile(path)}
                  className="inline rounded-sm border-b border-accent/50 font-mono text-[0.95em] text-accent transition-colors hover:border-accent hover:bg-accent-soft/40"
                  title={`Abrir ${path}`}
                >
                  {path}
                </button>
              );
            }
            return (
              <code className={codeClass} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {linked}
      </ReactMarkdown>
    </div>
  );
});
