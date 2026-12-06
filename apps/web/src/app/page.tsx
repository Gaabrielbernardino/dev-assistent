import Image from "next/image";
import Link from "next/link";
import { BrandMark } from "@/components/CharacterMark";
import { CompanionStage } from "@/components/CompanionStage";

const STEPS = [
  {
    title: "Você fala",
    body: "“Implemente a tela no projeto loja.” Sem abrir a IDE, sem trocar de janela.",
  },
  {
    title: "Ele entende e confirma",
    body: "Identifica projeto e intenção. Dúvida ou alto impacto (commit, push, deploy) pedem sim explícito.",
  },
  {
    title: "Seus agentes executam",
    body: "O pedido vai ao agente do projeto certo. Você acompanha na web — e depois na mesa.",
  },
];

export default function HomePage() {
  return (
    <main className="page-grid min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      <section className="relative overflow-hidden">
        <header className="relative z-10 mx-auto flex h-[84px] max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark className="h-8 w-7 text-[var(--ink)]" />
            <span className="text-[17px] font-semibold tracking-tight lowercase">
              dev assistant
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm text-[#111]/75 md:flex">
            <a href="#stage" className="hover:text-[var(--ink)]">
              Interactive
            </a>
            <a href="#como-funciona" className="hover:text-[var(--ink)]">
              About
            </a>
            <Link href="/app/projects" className="hover:text-[var(--ink)]">
              Specs
            </Link>
            <Link href="/app/ask" className="hover:text-[var(--ink)]">
              Order ↗
            </Link>
          </nav>

          <Link
            href="/app/ask"
            className="rounded-full border border-[#111]/22 bg-transparent px-5 py-2 text-sm font-medium transition hover:border-[#111]/55"
          >
            Launch Companion
          </Link>
        </header>

        <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 px-6 pb-20 pt-8 md:grid-cols-[0.95fr_1.15fr] md:gap-10 lg:gap-14 lg:pb-24 lg:pt-12">
          <div className="flex flex-col gap-7">
            <h1 className="rise max-w-[14ch] text-[clamp(2.6rem,5.2vw,4.4rem)] font-semibold leading-[1.02] tracking-[-0.04em]">
              Meet Dev Assistant.{" "}
              <span className="font-normal text-[#111]/80">
                Your voice desk companion.
              </span>
            </h1>
            <p className="rise-2 max-w-md text-[15px] leading-relaxed text-[var(--muted)] md:text-base">
              Um controlador quieto e responsivo que vive na web — e depois na
              sua mesa. Fale o pedido, confirme o que importa e deixe seus
              agentes trabalharem nos projetos certos.
            </p>
            <div className="rise-3 flex flex-wrap items-center gap-6">
              <Link
                href="/app/ask"
                className="rounded-full bg-[var(--ink)] px-7 py-3 text-sm font-medium text-[#f3f2ee] transition hover:bg-[#2a2a2a]"
              >
                Pedir por voz
              </Link>
              <a
                href="#stage"
                className="group inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]"
              >
                Watch behaviors
                <span
                  aria-hidden
                  className="transition-transform group-hover:translate-x-0.5"
                >
                  →
                </span>
              </a>
            </div>
          </div>

          <div id="stage" className="rise-3 scroll-mt-24">
            <CompanionStage />
          </div>
        </div>
      </section>

      <section
        id="como-funciona"
        className="border-t border-[var(--line)] bg-[var(--paper)]/80"
      >
        <div className="mx-auto max-w-6xl px-6 py-24">
          <h2 className="max-w-xl text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.03em]">
            Um pedido falado. O projeto certo. Nada sai sem você aprovar.
          </h2>
          <ol className="mt-14 grid gap-10 border-t border-[var(--line)] pt-10 md:grid-cols-3 md:gap-0">
            {STEPS.map((step) => (
              <li
                key={step.title}
                className="md:border-l md:border-[var(--line)] md:px-8 md:first:border-l-0 md:first:pl-0"
              >
                <h3 className="text-lg font-semibold tracking-tight">
                  {step.title}
                </h3>
                <p className="mt-3 max-w-xs leading-relaxed text-[var(--muted)]">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="hardware" className="border-t border-[var(--line)]">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-24 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="relative aspect-[16/10] overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--stage)]">
            <Image
              src="/brand/companion-desk.webp"
              alt="Conceito do Dev Assistant físico sobre uma mesa de trabalho"
              fill
              sizes="(min-width: 1024px) 620px, 100vw"
              className="object-cover"
            />
          </div>
          <div className="flex flex-col gap-5">
            <h2 className="text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.03em]">
              First on the web. Then on your desk.
            </h2>
            <p className="max-w-md leading-relaxed text-[var(--muted)]">
              O companheiro físico usa o mesmo fluxo de pedidos e confirmações.
              Hoje você já pede por voz no navegador.
            </p>
            <Link
              href="/app/projects"
              className="w-fit rounded-full border border-[#111]/22 px-5 py-2.5 text-sm font-medium transition hover:border-[#111]/55"
            >
              Configurar projetos
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--line)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-8 text-sm text-[var(--muted)]">
          <span className="flex items-center gap-2 text-[var(--ink)]">
            <BrandMark className="h-5 w-4" />
            <span className="lowercase">dev assistant</span>
          </span>
          <span>Prototype · 2026</span>
        </div>
      </footer>
    </main>
  );
}