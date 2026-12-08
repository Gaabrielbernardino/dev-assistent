import { useEffect, useState } from "react";

function isNativeDesk() {
  return typeof window !== "undefined" && Boolean(window.deskAssistant?.isNative);
}

export function WindowChrome() {
  const [native, setNative] = useState(false);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    setNative(isNativeDesk());
    const bridge = window.deskAssistant;
    if (!bridge?.windowIsMaximized) return;
    void bridge.windowIsMaximized().then(setMaximized);
    return bridge.onWindowState?.((state) => {
      setMaximized(Boolean(state.maximized));
    });
  }, []);

  if (!native) return null;

  return (
    <div className="desk-no-drag ml-1 flex h-full shrink-0 items-stretch">
      <button
        type="button"
        aria-label="Minimizar"
        title="Minimizar"
        className="desk-win-btn"
        onClick={() => void window.deskAssistant?.windowMinimize?.()}
      >
        <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
          <path d="M2 6h8" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restaurar" : "Maximizar"}
        title={maximized ? "Restaurar" : "Maximizar"}
        className="desk-win-btn"
        onClick={() => void window.deskAssistant?.windowMaximizeToggle?.()}
      >
        {maximized ? (
          <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
            <path
              d="M3.5 4.5h5v5h-5zM4.5 3.5h5v5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.1"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
            <rect
              x="2.5"
              y="2.5"
              width="7"
              height="7"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.1"
            />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label="Fechar"
        title="Fechar"
        className="desk-win-btn desk-win-btn-close"
        onClick={() => void window.deskAssistant?.windowClose?.()}
      >
        <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
          <path
            d="M3 3l6 6M9 3l-6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}
