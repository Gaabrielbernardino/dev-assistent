import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

function subscribe(onStoreChange: () => void) {
  window.addEventListener("popstate", onStoreChange);
  return () => window.removeEventListener("popstate", onStoreChange);
}

function getSearchSnapshot() {
  return window.location.search;
}

function getPathSnapshot() {
  return window.location.pathname || "/";
}

/** Compatível com o uso da Ask (antes next/navigation). */
export function useSearchParams(): URLSearchParams {
  const search = useSyncExternalStore(subscribe, getSearchSnapshot, () => "");
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, getPathSnapshot, () => "/");
}

export function useRouter() {
  const [, bump] = useState(0);
  const notify = useCallback(() => {
    bump((n) => n + 1);
    window.dispatchEvent(new Event("popstate"));
  }, []);

  useEffect(() => {
    // keep hook API stable
  }, []);

  return useMemo(
    () => ({
      replace(href: string, _opts?: { scroll?: boolean }) {
        const url = href.startsWith("?")
          ? `${window.location.pathname}${href}`
          : href.startsWith("/")
            ? href
            : `/${href}`;
        window.history.replaceState(window.history.state, "", url);
        notify();
      },
      push(href: string) {
        const url = href.startsWith("?")
          ? `${window.location.pathname}${href}`
          : href.startsWith("/")
            ? href
            : `/${href}`;
        window.history.pushState(window.history.state, "", url);
        notify();
      },
    }),
    [notify],
  );
}
