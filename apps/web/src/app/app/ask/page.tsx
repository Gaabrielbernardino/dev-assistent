"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  confirmOrder,
  createOrder,
  rejectOrder,
  type Order,
} from "@/lib/api";
import { useSpeechRecognition } from "@/hooks/useSpeechRecognition";

export default function AskPage() {
  const speech = useSpeechRecognition("pt-BR");
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSource, setLastSource] = useState<"voice" | "text">("voice");

  async function submitUtterance(utterance: string, source: "voice" | "text") {
    const text = utterance.trim();
    if (!text) {
      setError("Diga ou escreva um pedido.");
      return;
    }
    setBusy(true);
    setError(null);
    setLastSource(source);
    try {
      const created = await createOrder({ utterance: text, source });
      setOrder(created);
      if (source === "voice") {
        speech.setTranscript(text);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao enviar pedido");
    } finally {
      setBusy(false);
    }
  }

  async function onTextSubmit(event: FormEvent) {
    event.preventDefault();
    await submitUtterance(speech.transcript, "text");
  }

  async function onVoiceSend() {
    speech.stop();
    await submitUtterance(speech.transcript, "voice");
  }

  async function onConfirm() {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await confirmOrder(order.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao confirmar");
    } finally {
      setBusy(false);
    }
  }

  async function onReject() {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await rejectOrder(order.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao rejeitar");
    } finally {
      setBusy(false);
    }
  }

  const listening = speech.status === "listening";
  const showFallbackHint =
    speech.status === "unsupported" ||
    speech.status === "denied" ||
    speech.status === "error";

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 px-6 py-12">
      <header className="space-y-2">
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/" className="text-sky-400 hover:underline">
            ← Início
          </Link>
          <Link href="/app/projects" className="text-slate-400 hover:underline">
            Projetos
          </Link>
        </div>
        <h1 className="text-3xl font-semibold">Pedir por voz</h1>
        <p className="text-slate-300">
          Fale o pedido. Em dúvida ou ação de alto impacto, o assistente pede
          confirmação antes de seguir.
        </p>
      </header>

      <section className="flex flex-col items-center gap-4 border border-slate-700/80 bg-slate-900/40 p-6">
        <button
          type="button"
          onClick={() => (listening ? speech.stop() : speech.start())}
          disabled={!speech.canUseVoice || busy}
          className={`flex h-28 w-28 items-center justify-center rounded-full text-sm font-semibold transition ${
            listening
              ? "bg-rose-500 text-white animate-pulse"
              : "bg-sky-500 text-slate-950"
          } disabled:cursor-not-allowed disabled:opacity-50`}
          aria-pressed={listening}
        >
          {listening ? "Ouvindo…" : "Falar"}
        </button>
        <p className="text-center text-sm text-slate-400">
          {listening
            ? "Pode falar. Toque de novo para parar."
            : showFallbackHint
              ? "Voz indisponível — use o texto abaixo."
              : "Toque no microfone e diga o pedido."}
        </p>
        {speech.transcript ? (
          <p className="w-full rounded border border-slate-600 bg-slate-950/60 px-3 py-2 text-sm">
            “{speech.transcript}”
          </p>
        ) : null}
        {speech.transcript && !listening ? (
          <button
            type="button"
            onClick={() => void onVoiceSend()}
            disabled={busy}
            className="rounded bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 disabled:opacity-60"
          >
            Enviar pedido por voz
          </button>
        ) : null}
      </section>

      <form
        onSubmit={onTextSubmit}
        className="flex flex-col gap-3 border border-slate-700/60 p-5"
      >
        <label className="text-sm text-slate-300" htmlFor="utterance">
          Fallback em texto {showFallbackHint ? "(necessário agora)" : "(se a voz falhar)"}
        </label>
        <textarea
          id="utterance"
          value={speech.transcript}
          onChange={(e) => speech.setTranscript(e.target.value)}
          rows={3}
          className="rounded border border-slate-600 bg-slate-950 px-3 py-2"
          placeholder='Ex.: "Faça uma revisão no projeto dev-assistent"'
        />
        <button
          type="submit"
          disabled={busy}
          className="w-fit rounded border border-slate-500 px-4 py-2 text-sm disabled:opacity-60"
        >
          Enviar como texto
        </button>
      </form>

      {(error || speech.error) && (
        <p className="rounded border border-red-500/40 bg-red-950/40 px-3 py-2 text-sm text-red-200">
          {error ?? speech.error}
        </p>
      )}

      {busy ? (
        <p className="text-sm text-slate-400">Processando…</p>
      ) : null}

      {order ? (
        <section className="space-y-3 border border-slate-700/80 bg-slate-900/50 p-5">
          <h2 className="text-lg font-medium">Resultado</h2>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-slate-400">Status</dt>
            <dd>{order.status}</dd>
            <dt className="text-slate-400">Projeto</dt>
            <dd>{order.projectSlug ?? "—"}</dd>
            <dt className="text-slate-400">Intenção</dt>
            <dd>{order.intent ?? "—"}</dd>
            <dt className="text-slate-400">Origem</dt>
            <dd>
              {order.source} (último envio: {lastSource})
            </dd>
            <dt className="text-slate-400">Alto impacto</dt>
            <dd>{order.highImpact ? "sim" : "não"}</dd>
          </dl>
          {order.message ? (
            <p className="text-sm text-slate-300">{order.message}</p>
          ) : null}

          {order.status === "needs_confirmation" ? (
            <div className="space-y-3 rounded border border-amber-500/40 bg-amber-950/30 p-4">
              <p className="text-sm text-amber-100">
                {order.confirmationPrompt ?? "Confirma este pedido?"}
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => void onConfirm()}
                  disabled={busy}
                  className="rounded bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => void onReject()}
                  disabled={busy}
                  className="rounded border border-slate-500 px-4 py-2 text-sm"
                >
                  Não
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
