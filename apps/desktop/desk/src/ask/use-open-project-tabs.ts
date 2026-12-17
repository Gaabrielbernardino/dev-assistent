import { useEffect, useState } from "react";
import type { Project } from "@/lib/api";
import { readOpenProjectTabs, writeOpenProjectTabs } from "./desk-helpers";

/** Abas de projeto: a ativa sempre entra na faixa; remove slugs órfãos. */
export function useOpenProjectTabs(
  activeProjectSlug: string | null | undefined,
  projects: Project[],
) {
  const [openProjectTabs, setOpenProjectTabs] = useState<string[]>(() =>
    typeof window !== "undefined" ? readOpenProjectTabs() : [],
  );

  useEffect(() => {
    const active = activeProjectSlug?.trim() || null;
    const known = new Set(projects.map((project) => project.slug));
    setOpenProjectTabs((prev) => {
      let next = prev.filter((slug) => known.size === 0 || known.has(slug));
      if (active && !next.includes(active)) {
        next = [...next, active];
      }
      if (
        next.length === prev.length &&
        next.every((slug, i) => slug === prev[i])
      ) {
        return prev;
      }
      writeOpenProjectTabs(next);
      return next;
    });
  }, [activeProjectSlug, projects]);

  return { openProjectTabs, setOpenProjectTabs };
}
