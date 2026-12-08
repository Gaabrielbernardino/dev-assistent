import Image from "next/image";
import Link from "next/link";
import { BrandMark } from "@/components/CharacterMark";
import { CompanionStage } from "@/components/CompanionStage";
import { ThemeToggle } from "@/components/ThemeToggle";

const AGENTS = [
  { name: "Claude Code", icon: "/agent-icons/claude-color.svg" },
  { name: "Codex", icon: "/agent-icons/codex-color.svg" },
  { name: "Cursor", icon: "/agent-icons/cursor.svg" },
  { name: "Antigravity", icon: "/agent-icons/antigravity-color.svg" },
];

const STEPS = [
  {
    title: "Você fala",
    body: "“Implemente a tela no projeto loja.” Sem abrir a IDE, sem trocar de janela.",
  },
  {
    title: "Ele entende e confirma",
    body: "Identifica projeto e intenção. Dúvida ou alto impacto (commit, push, deploy) pedem um sim explícito.",
  },
  {
    title: "Seus agentes executam",
    body: "O pedido vai ao agente do projeto certo. Você acompanha o progresso ao vivo na mesa.",
  },
];

const FEATURES = [
  {
    title: "Vários projetos, uma mesa",
    body: "Troque de projeto, branch e sessão sem perder o contexto de cada um.",
    icon: (
      <path d="M2.5 4.5h4l1.2 1.5h5.8v6.5h-11z" />
    ),
  },
  {
    title: "Nada sai sem seu sim",
    body: "Commit, push e deploy sempre passam por uma confirmação clara.",
    icon: (
      <>
        <path d="M8 1.8 13 3.6v4c0 3-2.2 5.3-5 6.6-2.8-1.3-5-3.6-5-6.6v-4z" />
        <path d="m5.8 8 1.6 1.6 3-3.2" />
      </>
    ),
  },
  {
    title: "Git ao alcance",
    body: "Terminal git, branches e desfazer por pedido, direto da mesa.",
    icon: (
      <>
        <circle cx="4.5" cy="3.5" r="1.5" />
        <circle cx="4.5" cy="12.5" r="1.5" />
        <circle cx="11.5" cy="6" r="1.5" />
        <path d="M4.5 5v6M11.5 7.5c0 2-2 2.5-7 3.5" />
      </>
    ),
  },
  {
    title: "Voz, texto ou anexo",
    body: "Fale, digite ou arraste um arquivo. O que for mais rápido no momento.",
    icon: (
      <>
        <rect x="5.5" y="1.8" width="5" height="8" rx="2.5" />
        <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" />
      </>
    ),
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-canvas text-fg">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark className="h-7 w-6 text-fg" />
            <span className="text-[16px] font-semibold tracking-tight lowercase">
              dev assistant
            </span>
          </Link>

          <nav
            aria-label="Seções"
            className="hidden items-center gap-1 text-sm text-fg-muted md:flex"
          >
            <a
              href="#como-funciona"
              className="rounded-md px-3 py-1.5 transition hover:bg-subtle hover:text-fg"
            >
              Como funciona
            </a>
            <a
              href="#recursos"
              className="rounded-md px-3 py-1.5 transition hover:bg-subtle hover:text-fg"
            >
              Recursos
            </a>
            <a
              href="#hardware"
              className="rounded-md px-3 py-1.5 transition hover:bg-subtle hover:text-fg"
            >
              Na sua mesa
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <a href="#abrir-app" className="ui-btn ui-btn-primary ui-btn-sm">
              Abrir a mesa
            </a>
          </div>
        </div>
      </header>

      {/* Hero centralizado */}
      <section className="relative overflow-hidden border-b border-line">
        <div
          aria-hidden
          className="page-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]"
        />
        <div className="relative mx-auto flex max-w-6xl flex-col items-center px-6 pb-16 pt-16 text-center sm:pt-24">
          <a
            href="#abrir-app"
            className="rise group inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-xs font-medium text-fg-muted shadow-card transition hover:border-line-strong hover:text-fg"
          >
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent">
              Novo
            </span>
            App desktop com voz, Git e vários agentes
            <span
              aria-hidden
              className="transition-transform group-hover:translate-x-0.5"
            >
              →
            </span>
          </a>

          <h1 className="rise mt-6 max-w-[18ch] text-[clamp(2.5rem,6vw,4.5rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
            Peça em voz alta. Seus agentes de código fazem o resto.
          </h1>
          <p className="rise-2 mt-5 max-w-xl text-base leading-relaxed text-fg-muted sm:text-lg">
            Um controlador de mesa para Claude Code, Codex, Cursor e
            Antigravity. Fale o pedido, confirme o que importa e acompanhe tudo
            em um só lugar.
          </p>
          <div className="rise-3 mt-8 flex flex-wrap items-center justify-center gap-3">
            <a href="#abrir-app" className="ui-btn ui-btn-primary ui-btn-lg">
              Começar agora
              <span aria-hidden>→</span>
            </a>
            <a href="#como-funciona" className="ui-btn ui-btn-secondary ui-btn-lg">
              Ver como funciona
            </a>
          </div>

          <div className="rise-3 mt-12 flex flex-col items-center gap-4">
            <p className="ui-eyebrow">Funciona com</p>
            <ul className="flex flex-wrap items-center justify-center gap-x-7 gap-y-3">
              {AGENTS.map((agent) => (
                <li
                  key={agent.name}
                  className="flex items-center gap-2 text-sm font-medium text-fg-muted"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={agent.icon}
                    alt=""
                    width={18}
                    height={18}
                    className="h-[18px] w-[18px] object-contain"
                  />
                  {agent.name}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Como funciona + palco interativo */}
      <section id="como-funciona" className="scroll-mt-16 border-b border-line">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 lg:grid-cols-[1fr_1.05fr] lg:gap-16 lg:py-24">
          <div>
            <p className="ui-eyebrow">Como funciona</p>
            <h2 className="mt-3 max-w-md text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.03em]">
              Um pedido falado. O projeto certo. Nada sai sem você aprovar.
            </h2>
            <ol className="mt-10 space-y-3">
              {STEPS.map((step, index) => (
                <li key={step.title} className="ui-card flex gap-4 p-4">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-subtle font-mono text-xs font-semibold text-fg-muted">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-semibold tracking-tight">
                      {step.title}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-fg-muted">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div id="stage">
            <CompanionStage />
          </div>
        </div>
      </section>

      {/* Recursos */}
      <section id="recursos" className="scroll-mt-16 border-b border-line bg-subtle/60">
        <div className="mx-auto max-w-6xl px-6 py-20 lg:py-24">
          <p className="ui-eyebrow">Recursos</p>
          <h2 className="mt-3 max-w-xl text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.03em]">
            Tudo o que você precisa para delegar com tranquilidade.
          </h2>
          <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="ui-card p-5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-subtle text-fg">
                  <svg
                    aria-hidden
                    viewBox="0 0 16 16"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    {feature.icon}
                  </svg>
                </span>
                <h3 className="mt-4 font-semibold tracking-tight">
                  {feature.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  {feature.body}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Hardware */}
      <section id="hardware" className="scroll-mt-16 border-b border-line">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 lg:grid-cols-[1.1fr_0.9fr] lg:py-24">
          <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-line bg-subtle shadow-pop">
            <Image
              src="/brand/companion-desk.webp"
              alt="Conceito do Dev Assistant físico sobre uma mesa de trabalho"
              fill
              sizes="(min-width: 1024px) 620px, 100vw"
              className="object-cover"
            />
          </div>
          <div className="flex flex-col gap-5">
            <p className="ui-eyebrow">Na sua mesa</p>
            <h2 className="text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.03em]">
              Primeiro na web. Depois, ao seu lado.
            </h2>
            <p className="max-w-md leading-relaxed text-fg-muted">
              O companheiro físico usa o mesmo fluxo de pedidos e confirmações.
              Hoje a mesa roda no app desktop; a landing fica na web.
            </p>
            <a href="#abrir-app" className="ui-btn ui-btn-secondary w-fit">
              Abrir a mesa
              <span aria-hidden>→</span>
            </a>
          </div>
        </div>
      </section>

      {/* CTA final — app desktop */}
      <section id="abrir-app" className="scroll-mt-16 px-6 py-20">
        <div className="mx-auto flex max-w-4xl flex-col items-center gap-6 rounded-2xl border border-line bg-surface px-6 py-14 text-center shadow-card">
          <h2 className="max-w-lg text-[clamp(1.5rem,2.8vw,2.125rem)] font-semibold leading-tight tracking-[-0.03em]">
            Pronto para fazer o primeiro pedido?
          </h2>
          <p className="max-w-md text-fg-muted">
            A mesa vive no app desktop (Electron). Na raiz do repo:
          </p>
          <pre className="w-full max-w-md overflow-x-auto rounded-xl border border-line bg-subtle px-4 py-3 text-left font-mono text-sm text-fg">
            npm run desktop
          </pre>
          <p className="max-w-md text-sm text-fg-muted">
            Na primeira vez use <code className="font-mono text-fg">npm run dev:desktop</code>{" "}
            (build da API + Vite da mesa + janela).
          </p>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-fg-muted">
          <span className="flex items-center gap-2 text-fg">
            <BrandMark className="h-5 w-4" />
            <span className="lowercase">dev assistant</span>
          </span>
          <span>Protótipo · 2026</span>
        </div>
      </footer>
    </main>
  );
}
