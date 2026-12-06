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
        Skeleton do monorepo no ar. Em breve: configuração de projetos e pedidos
        por voz.
      </p>
      <p className="text-sm text-slate-500">apps/web · Next.js</p>
    </main>
  );
}
