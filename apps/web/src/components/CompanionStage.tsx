"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

const BEHAVIORS = [
  { id: "listen", label: "Listen", caption: "listening · “revise o projeto…”" },
  { id: "think", label: "Think", caption: "intent · project resolved" },
  { id: "confirm", label: "Confirm", caption: "high impact · awaiting yes" },
  { id: "idle", label: "Idle", caption: "ready on your desk" },
] as const;

const STEP_MS = 3800;

function OrbitalRings() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <svg viewBox="0 0 400 400" className="orbit-a absolute inset-[4%] h-[92%] w-[92%]">
        <ellipse
          cx="200"
          cy="200"
          rx="178"
          ry="108"
          fill="none"
          stroke="#111"
          strokeOpacity="0.35"
          strokeWidth="0.9"
          transform="rotate(-18 200 200)"
        />
      </svg>
      <svg viewBox="0 0 400 400" className="orbit-b absolute inset-[2%] h-[96%] w-[96%]">
        <ellipse
          cx="200"
          cy="200"
          rx="168"
          ry="128"
          fill="none"
          stroke="#111"
          strokeOpacity="0.22"
          strokeWidth="0.7"
          transform="rotate(32 200 200)"
        />
      </svg>
      <svg viewBox="0 0 400 400" className="orbit-c absolute inset-0 h-full w-full">
        <ellipse
          cx="200"
          cy="200"
          rx="188"
          ry="96"
          fill="none"
          stroke="#111"
          strokeOpacity="0.16"
          strokeWidth="0.6"
          transform="rotate(-52 200 200)"
        />
      </svg>
    </div>
  );
}

export function CompanionStage() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(4);

  useEffect(() => {
    if (paused) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const timer = window.setTimeout(() => {
      setActive((i) => (i + 1) % BEHAVIORS.length);
      setElapsed((s) => (s % 18) + 1);
    }, STEP_MS);
    return () => window.clearTimeout(timer);
  }, [active, paused]);

  const progress = ((active + 1) / BEHAVIORS.length) * 100;
  const timeLabel = `0:${String(elapsed).padStart(2, "0")}`;

  return (
    <div className="relative overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--stage)] shadow-[0_28px_70px_-28px_rgba(17,17,17,0.35)]">
      <div className="relative aspect-[5/5.15] w-full sm:aspect-[6/5.35]">
        <Image
          src="/brand/companion-black.webp"
          alt="Companheiro físico Dev Assistant, corpo preto fosco com viseira"
          fill
          priority
          sizes="(min-width: 1024px) 560px, 100vw"
          className="companion-bob object-contain object-center p-8 sm:p-10"
        />
        <OrbitalRings />

        <div
          aria-hidden
          className="eye-glow pointer-events-none absolute left-1/2 top-[42%] h-3 w-16 -translate-x-1/2 rounded-full bg-[var(--accent)]/25 blur-md"
        />

        <ol
          className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col gap-3.5 sm:right-5"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          {BEHAVIORS.map((behavior, index) => {
            const isActive = index === active;
            return (
              <li key={behavior.id}>
                <button
                  type="button"
                  onClick={() => setActive(index)}
                  aria-pressed={isActive}
                  className={`flex items-baseline gap-2 font-[family-name:var(--font-mono)] text-[11px] uppercase tracking-[0.1em] transition-colors sm:text-xs ${
                    isActive
                      ? "text-[var(--ink)]"
                      : "text-[#111]/40 hover:text-[#111]/70"
                  }`}
                >
                  <span className="tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span
                    className={
                      isActive
                        ? "underline decoration-1 underline-offset-[5px]"
                        : ""
                    }
                  >
                    {behavior.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="flex flex-col gap-3 border-t border-[var(--line)] bg-[#d0d0d0]/55 px-5 py-4 backdrop-blur-[2px] sm:px-6">
        <p
          key={BEHAVIORS[active].id}
          className="rise font-[family-name:var(--font-mono)] text-xs text-[#111]/70"
          aria-live="polite"
        >
          {BEHAVIORS[active].caption}
        </p>
        <div className="flex items-center gap-4">
          <span className="font-[family-name:var(--font-mono)] text-[11px] tabular-nums text-[#111]/55">
            {timeLabel} / interactive
          </span>
          <div className="relative h-px flex-1 bg-[#111]/15">
            <div
              className="absolute left-0 top-0 h-px bg-[var(--ink)] transition-[width] duration-700 ease-out"
              style={{ width: `${progress}%` }}
            />
            <div
              className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--ink)] transition-[left] duration-700 ease-out"
              style={{ left: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}