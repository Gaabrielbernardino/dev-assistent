import { useCallback, useRef } from "react";

/**
 * Devolve uma função com identidade estável que sempre chama a versão mais
 * recente de `fn`. Permite passar handlers do `page.tsx` (recriados a cada
 * render) a componentes `memo` sem quebrar a memoização.
 */
export function useStableCallback<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A) => ref.current(...args), []);
}
