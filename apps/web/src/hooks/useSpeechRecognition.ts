"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionEventLike = {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

export type SpeechStatus =
  | "unsupported"
  | "idle"
  | "listening"
  | "denied"
  | "error";

export function useSpeechRecognition(locale = "pt-BR") {
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const speechWindow = window as SpeechWindow;
    const Ctor =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Ctor) {
      setStatus("unsupported");
      return;
    }

    const recognition = new Ctor();
    recognition.lang = locale;
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        parts.push(event.results[i][0]?.transcript ?? "");
      }
      setTranscript(parts.join(" ").trim());
    };

    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setStatus("denied");
        setError("Microfone bloqueado. Use o campo de texto.");
      } else if (event.error !== "aborted") {
        setStatus("error");
        setError(`Falha na voz (${event.error}). Use o texto.`);
      }
    };

    recognition.onend = () => {
      setStatus((current) =>
        current === "denied" || current === "unsupported" ? current : "idle",
      );
    };

    recognitionRef.current = recognition;
    setStatus("idle");

    return () => {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
      recognitionRef.current = null;
    };
  }, [locale]);

  const start = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) {
      setStatus("unsupported");
      setError("Reconhecimento de voz indisponível neste navegador.");
      return;
    }
    setError(null);
    setTranscript("");
    try {
      recognition.start();
      setStatus("listening");
    } catch {
      setStatus("error");
      setError("Não foi possível iniciar o microfone. Use o texto.");
    }
  }, []);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  return {
    status,
    transcript,
    setTranscript,
    error,
    start,
    stop,
    canUseVoice: status !== "unsupported" && status !== "denied",
  };
}
