const SIDEBAR_EXPANDED_KEY_PREFIX = "suitee:sidebar-expanded:";

function resolveSidebarKey(userId?: string | null): string | null {
  const id = typeof userId === "string" ? userId.trim() : "";
  return id ? `${SIDEBAR_EXPANDED_KEY_PREFIX}${id}` : null;
}

export function readSidebarExpandedPreference(userId?: string | null): boolean | null {
  if (typeof window === "undefined") return null;
  const key = resolveSidebarKey(userId);
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Storage indisponível (modo privado/sandbox restrito).
  }
  return null;
}

export function writeSidebarExpandedPreference(expanded: boolean, userId?: string | null): void {
  if (typeof window === "undefined") return;
  const key = resolveSidebarKey(userId);
  if (!key) return;
  try {
    window.localStorage.setItem(key, expanded ? "true" : "false");
  } catch {
    // Storage indisponível.
  }
}

export function clearSidebarExpandedPreference(userId?: string | null): void {
  if (typeof window === "undefined") return;
  const key = resolveSidebarKey(userId);
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage indisponível.
  }
}
