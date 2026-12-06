import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-4 px-6">
      <p className="text-sm uppercase tracking-[0.2em] text-sky-400">
        Dev Assistant
      </p>
      <h1 className="text-4xl font-semibold leading-tight md:text-5xl">
        Controlador de mesa por voz
      </h1>
      <p className="max-w-xl text-lg text-slate-300">
        Configure projetos e, em breve, peça tarefas por voz sem abrir a IDE.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/app/ask"
          className="w-fit rounded bg-sky-500 px-4 py-2 font-medium text-slate-950"
        >
          Pedir por voz
        </Link>
        <Link
          href="/app/projects"
          className="w-fit rounded border border-slate-500 px-4 py-2 font-medium text-slate-100"
        >
          Configurar projetos
        </Link>
      </div>
    </main>
  );
}

