"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  createProject,
  deleteProject,
  listProjects,
  type Project,
} from "@/lib/api";

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("dev-assistent");
  const [speakableAlias, setSpeakableAlias] = useState("dev assistente");
  const [localPath, setLocalPath] = useState(
    "C:\\Users\\gabri\\OneDrive\\Desktop\\dev-assistent",
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setProjects(await listProjects());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createProject({
        name,
        speakableAlias,
        localPath: localPath.trim() || undefined,
      });
      setName("");
      setSpeakableAlias("");
      setLocalPath("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao salvar");
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(id: string) {
    setError(null);
    try {
      await deleteProject(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao remover");
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 px-6 py-12">
      <header className="space-y-2">
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/" className="text-sky-400 hover:underline">
            ← Dev Assistant
          </Link>
          <Link href="/app/ask" className="text-slate-400 hover:underline">
            Pedir por voz
          </Link>
        </div>
        <h1 className="text-3xl font-semibold">Projetos</h1>
        <p className="text-slate-300">
          Cadastre projetos com um alias falável para o assistente reconhecer
          nos pedidos por voz.
        </p>
      </header>

      <form
        onSubmit={onSubmit}
        className="flex flex-col gap-4 border border-slate-700/80 bg-slate-900/40 p-5"
      >
        <label className="flex flex-col gap-1 text-sm">
          Nome
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="rounded border border-slate-600 bg-slate-950 px-3 py-2"
            placeholder="dev-assistent"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Alias falável
          <input
            value={speakableAlias}
            onChange={(e) => setSpeakableAlias(e.target.value)}
            required
            className="rounded border border-slate-600 bg-slate-950 px-3 py-2"
            placeholder="dev assistente"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Caminho local (obrigatório para o agente executar)
          <input
            value={localPath}
            onChange={(e) => setLocalPath(e.target.value)}
            className="rounded border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-xs"
            placeholder="C:\Users\...\meu-projeto"
          />
        </label>
        <button
          type="submit"
          disabled={saving}
          className="rounded bg-sky-500 px-4 py-2 font-medium text-slate-950 disabled:opacity-60"
        >
          {saving ? "Salvando…" : "Cadastrar projeto"}
        </button>
      </form>

      {error ? (
        <p className="rounded border border-red-500/40 bg-red-950/40 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Lista</h2>
        {loading ? (
          <p className="text-sm text-slate-400">Carregando…</p>
        ) : projects.length === 0 ? (
          <p className="text-sm text-slate-400">Nenhum projeto ainda.</p>
        ) : (
          <ul className="space-y-2">
            {projects.map((project) => (
              <li
                key={project.id}
                className="flex items-start justify-between gap-4 border border-slate-700/60 px-4 py-3"
              >
                <div>
                  <p className="font-medium">{project.name}</p>
                  <p className="text-sm text-slate-400">
                    slug: {project.slug} · fala: “{project.speakableAlias}”
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    {project.localPath || "sem caminho local"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onDelete(project.id)}
                  className="text-sm text-red-300 hover:underline"
                >
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
