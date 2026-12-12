import type { ReactNode } from "react";

/**
 * Caminhos relativos de projeto (ex.: docs/regras.md, src/app.tsx).
 * Evita URLs e tokens soltos.
 */
export const PROJECT_FILE_PATH_RE =
  /(?<![\w./@-])((?:[\w.-]+\/)+[\w.-]+\.[A-Za-z0-9]{1,16})\b/g;

const EXT_OK =
  /\.(md|mdx|txt|json|ya?ml|toml|ts|tsx|js|jsx|mjs|cjs|css|scss|html?|py|rs|go|java|kt|swift|sql|sh|ps1|env|gitignore|dockerignore|xml|svg|csv|proto|graphql|gql|vue|svelte)$/i;

export function looksLikeProjectFilePath(value: string): boolean {
  const path = value.trim().replace(/^`+|`+$/g, "");
  if (!path || path.includes("://") || path.startsWith("/")) return false;
  if (path.includes("..")) return false;
  if (!path.includes("/")) return false;
  return EXT_OK.test(path);
}

export function normalizeProjectFilePath(value: string): string {
  return value.trim().replace(/^`+|`+$/g, "").replace(/^\.\//, "");
}

/** Quebra texto em nós; caminhos viram botões/links. */
export function renderTextWithProjectFileLinks(
  text: string,
  onOpen: (path: string) => void,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = new RegExp(PROJECT_FILE_PATH_RE.source, "g");
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = re.exec(text)) !== null) {
    const raw = match[1] ?? match[0];
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    if (EXT_OK.test(raw) && !raw.includes("..")) {
      const filePath = normalizeProjectFilePath(raw);
      nodes.push(
        <button
          key={`file-${key++}-${filePath}`}
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpen(filePath);
          }}
          className="inline rounded-sm border-b border-accent/50 font-mono text-[0.95em] text-accent transition-colors hover:border-accent hover:bg-accent-soft/40"
          title={`Abrir ${filePath}`}
        >
          {filePath}
        </button>,
      );
    } else {
      nodes.push(match[0]);
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes.length > 0 ? nodes : [text];
}

/**
 * Converte caminhos em links markdown `project-file:` (fora de fences).
 */
export function linkifyProjectPathsInMarkdown(source: string): string {
  const parts = source.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith("```")) return part;
      return part.replace(new RegExp(PROJECT_FILE_PATH_RE.source, "g"), (full, path: string) => {
        if (!EXT_OK.test(path)) return full;
        return `[${path}](project-file:${path})`;
      });
    })
    .join("");
}
