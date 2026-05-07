import {
 createContext,
 useCallback,
 useContext,
 useEffect,
 useMemo,
 useRef,
 useState,
 ReactNode,
} from "react";
import { useAuth } from "./AuthContext";
import {
 settingsService,
 ViewPreference,
} from "../services/settings.service";

const STORAGE_KEY = "suitee-view-preferences";
const DEBOUNCE_MS = 400;

type ViewPreferencesMap = Record<string, ViewPreference>;

interface ViewPreferencesContextType {
 preferences: ViewPreferencesMap;
 setScopePreference: (scope: string, next: ViewPreference) => void;
}

const ViewPreferencesContext = createContext<ViewPreferencesContextType>({
 preferences: {},
 setScopePreference: () => {},
});

function readFromStorage(): ViewPreferencesMap {
 try {
 const raw = localStorage.getItem(STORAGE_KEY);
 if (!raw) return {};
 const parsed = JSON.parse(raw);
 if (parsed && typeof parsed === "object") {
 return parsed as ViewPreferencesMap;
 }
 } catch {
 // ignore
 }
 return {};
}

function writeToStorage(prefs: ViewPreferencesMap) {
 try {
 localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
 } catch {
 // ignore
 }
}

export function ViewPreferencesProvider({ children }: { children: ReactNode }) {
 const { user } = useAuth();
 const [preferences, setPreferences] = useState<ViewPreferencesMap>(() => readFromStorage());

 const pendingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
 const pendingPayloads = useRef<Record<string, ViewPreference>>({});

 // Sync from API on auth (server vence sobre localStorage para acompanhar entre dispositivos).
 useEffect(() => {
 if (!user) return;
 settingsService
 .getPreferences()
 .then((prefs) => {
 const remote = prefs.view_preferences || {};
 setPreferences((prev) => {
 const merged = { ...prev, ...remote };
 writeToStorage(merged);
 return merged;
 });
 })
 .catch(() => {
 // keep local state on failure
 });
 }, [user]);

 const flushScope = useCallback((scope: string) => {
 const payload = pendingPayloads.current[scope];
 delete pendingPayloads.current[scope];
 delete pendingTimers.current[scope];
 if (!payload) return;
 settingsService
 .updatePreferences({ view_preferences: { [scope]: payload } })
 .catch((err) => {
 console.warn("[ViewPreferences] failed to persist scope", scope, err);
 });
 }, []);

 const setScopePreference = useCallback(
 (scope: string, next: ViewPreference) => {
 setPreferences((prev) => {
 const updated = { ...prev, [scope]: next };
 writeToStorage(updated);
 return updated;
 });

 pendingPayloads.current[scope] = next;
 if (pendingTimers.current[scope]) {
 clearTimeout(pendingTimers.current[scope]);
 }
 pendingTimers.current[scope] = setTimeout(() => flushScope(scope), DEBOUNCE_MS);
 },
 [flushScope]
 );

 useEffect(() => {
 const timers = pendingTimers.current;
 return () => {
 for (const key of Object.keys(timers)) {
 clearTimeout(timers[key]);
 }
 };
 }, []);

 const value = useMemo(
 () => ({ preferences, setScopePreference }),
 [preferences, setScopePreference]
 );

 return (
 <ViewPreferencesContext.Provider value={value}>
 {children}
 </ViewPreferencesContext.Provider>
 );
}

/**
 * Hook to read/write a typed slice of view preferences for a given scope.
 * Returns merged defaults + persisted overrides, plus a partial setter that
 * persists locally (immediate) and syncs to the server (debounced).
 */
export function useViewPreferences<T extends Record<string, unknown>>(
 scope: string,
 defaults: T
): [T, (patch: Partial<T>) => void] {
 const { preferences, setScopePreference } = useContext(ViewPreferencesContext);

 const stored = preferences[scope] as Partial<T> | undefined;
 const merged = useMemo(() => ({ ...defaults, ...(stored || {}) }) as T, [defaults, stored]);

 const setPartial = useCallback(
 (patch: Partial<T>) => {
 const next = { ...merged, ...patch } as T;
 setScopePreference(scope, next as unknown as ViewPreference);
 },
 [merged, scope, setScopePreference]
 );

 return [merged, setPartial];
}

export function useViewPreferencesContext() {
 return useContext(ViewPreferencesContext);
}
