import { useEffect, useState } from "react";

/**
 * React hook that subscribes to a CSS media query and returns whether it currently matches.
 *
 * Mirrors `window.matchMedia` with a listener — re-renders the consumer on changes.
 * Returns `false` on the very first render in environments without `window` (SSR-safe);
 * the SPA admin doesn't SSR so this is mostly defensive.
 *
 * Usage:
 *   const isDesktop = useMediaQuery("(min-width: 768px)");
 *   if (!isDesktop) return <ListView />;
 */
export function useMediaQuery(query: string): boolean {
  const getInitial = () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia(query).matches;
  };

  const [matches, setMatches] = useState<boolean>(getInitial);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);

    // Sync once in case query changed since last render
    setMatches(mql.matches);

    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }

    // Safari < 14 fallback
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [query]);

  return matches;
}

/** Tailwind breakpoint helpers — match the `sm/md/lg/xl` defaults. */
export const useIsMobile = () => useMediaQuery("(max-width: 767px)");
export const useIsTablet = () => useMediaQuery("(min-width: 768px) and (max-width: 1023px)");
export const useIsDesktop = () => useMediaQuery("(min-width: 1024px)");
/** True for `md` and up — the most common "use desktop layout" check. */
export const useIsAtLeastMd = () => useMediaQuery("(min-width: 768px)");
