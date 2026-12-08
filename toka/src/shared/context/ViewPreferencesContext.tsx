import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type ViewPreference = Record<string, unknown>;

type ViewPreferencesMap = Record<string, ViewPreference>;

export type RemotePreferencesClient = {
  getPreferences: () => Promise<{ view_preferences?: ViewPreferencesMap }>;
  updatePreferences: (data: { view_preferences: Record<string, ViewPreference> }) => Promise<unknown>;
};

interface ViewPreferencesContextType {
  preferences: ViewPreferencesMap;
  setScopePreference: (scope: string, next: ViewPreference) => void;
}

const STORAGE_KEY = "suitee-view-preferences";
const DEBOUNCE_MS = 400;

const ViewPreferencesContext = createContext<ViewPreferencesContextType>({
  preferences: {},
  setScopePreference: () => {},
});

function storageKeyFor(companyId?: string | null): string {
  const tenant = typeof companyId === "string" ? companyId.trim() : "";
  return tenant ? `${STORAGE_KEY}:${tenant}` : STORAGE_KEY;
}

function readFromStorage(key: string): ViewPreferencesMap {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed as ViewPreferencesMap;
  } catch {
    return {};
  }
  return {};
}

function writeToStorage(key: string, prefs: ViewPreferencesMap) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    return;
  }
}

export function ViewPreferencesProvider({
  children,
  userId,
  companyId,
  remoteClient,
}: {
  children: ReactNode;
  userId?: string | null;
  companyId?: string | null;
  remoteClient?: RemotePreferencesClient;
}) {
  const activeStorageKey = useMemo(() => storageKeyFor(companyId), [companyId]);
  const [preferences, setPreferences] = useState<ViewPreferencesMap>(() => readFromStorage(activeStorageKey));

  const pendingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingPayloads = useRef<Record<string, ViewPreference>>({});

  useEffect(() => {
    setPreferences(readFromStorage(activeStorageKey));
  }, [activeStorageKey]);

  useEffect(() => {
    if (!userId || !remoteClient) return;
    let cancelled = false;
    remoteClient
      .getPreferences()
      .then((prefs) => {
        if (cancelled) return;
        const remote = prefs.view_preferences || {};
        setPreferences((prev) => {
          const merged = { ...prev, ...remote };
          writeToStorage(activeStorageKey, merged);
          return merged;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [remoteClient, userId, activeStorageKey]);

  const flushScope = useCallback(
    (scope: string) => {
      const payload = pendingPayloads.current[scope];
      delete pendingPayloads.current[scope];
      delete pendingTimers.current[scope];
      if (!payload || !remoteClient) return;
      remoteClient.updatePreferences({ view_preferences: { [scope]: payload } }).catch(() => {});
    },
    [remoteClient],
  );

  useEffect(() => {
    return () => {
      for (const key of Object.keys(pendingTimers.current)) {
        clearTimeout(pendingTimers.current[key]);
      }
      pendingTimers.current = {};
      pendingPayloads.current = {};
    };
  }, [activeStorageKey]);

  const setScopePreference = useCallback(
    (scope: string, next: ViewPreference) => {
      setPreferences((prev) => {
        const updated = { ...prev, [scope]: next };
        writeToStorage(activeStorageKey, updated);
        return updated;
      });

      pendingPayloads.current[scope] = next;
      if (pendingTimers.current[scope]) clearTimeout(pendingTimers.current[scope]);
      pendingTimers.current[scope] = setTimeout(() => flushScope(scope), DEBOUNCE_MS);
    },
    [activeStorageKey, flushScope],
  );

  useEffect(() => {
    const timers = pendingTimers.current;
    return () => {
      for (const key of Object.keys(timers)) clearTimeout(timers[key]);
    };
  }, []);

  const value = useMemo(() => ({ preferences, setScopePreference }), [preferences, setScopePreference]);

  return <ViewPreferencesContext.Provider value={value}>{children}</ViewPreferencesContext.Provider>;
}

export function useViewPreferences<T extends Record<string, unknown>>(scope: string, defaults: T): [T, (patch: Partial<T>) => void] {
  const { preferences, setScopePreference } = useContext(ViewPreferencesContext);

  const stored = preferences[scope] as Partial<T> | undefined;
  const merged = useMemo(() => ({ ...defaults, ...(stored || {}) }) as T, [defaults, stored]);

  const setPartial = useCallback(
    (patch: Partial<T>) => {
      const next = { ...merged, ...patch } as T;
      setScopePreference(scope, next as unknown as ViewPreference);
    },
    [merged, scope, setScopePreference],
  );

  return [merged, setPartial];
}

export function useViewPreferencesContext() {
  return useContext(ViewPreferencesContext);
}

