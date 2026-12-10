import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import {
  HISTORY_WIDTH_MAX,
  HISTORY_WIDTH_MIN,
} from "./use-history-width";

export function HistoryResizeHandle({
  widthPx,
  onWidthChange,
}: {
  widthPx: number;
  onWidthChange: (px: number) => void;
}) {
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(widthPx);

  useEffect(() => {
    function onMove(event: globalThis.PointerEvent) {
      if (!draggingRef.current) return;
      const delta = event.clientX - startXRef.current;
      onWidthChange(startWidthRef.current + delta);
    }

    function onUp() {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      document.body.classList.remove("desk-col-resizing");
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.classList.remove("desk-col-resizing");
    };
  }, [onWidthChange]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    draggingRef.current = true;
    startXRef.current = event.clientX;
    startWidthRef.current = widthPx;
    document.body.classList.add("desk-col-resizing");
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onWidthChange(widthPx - 16);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onWidthChange(widthPx + 16);
    } else if (event.key === "Home") {
      event.preventDefault();
      onWidthChange(HISTORY_WIDTH_MIN);
    } else if (event.key === "End") {
      event.preventDefault();
      onWidthChange(HISTORY_WIDTH_MAX);
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionar histórico"
      aria-valuemin={HISTORY_WIDTH_MIN}
      aria-valuemax={HISTORY_WIDTH_MAX}
      aria-valuenow={widthPx}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className="desk-history-resize absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-col-resize touch-none lg:block"
    >
      <span
        aria-hidden
        className="desk-history-resize-line pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line transition-[background-color,box-shadow,width] duration-150"
      />
    </div>
  );
}
