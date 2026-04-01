import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react";
import { useAuth } from "./AuthContext";
import { settingsService } from "../services/settings.service";

interface FocusModeContextType {
  focusMode: boolean;
  toggleFocusMode: () => void;
}

const STORAGE_KEY = "suitee-focus-mode";

const FocusModeContext = createContext<FocusModeContextType>({
  focusMode: false,
  toggleFocusMode: () => {},
});

export function FocusModeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [focusMode, setFocusMode] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored !== null) return JSON.parse(stored);
    } catch {
      // ignore
    }
    return false;
  });

  // Sync from API on auth
  useEffect(() => {
    if (user) {
      settingsService.getPreferences().then((prefs) => {
        const value = prefs.focus_mode ?? false;
        setFocusMode(value);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      }).catch(() => {
        // keep local state
      });
    }
  }, [user]);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      settingsService.updatePreferences({ focus_mode: next }).catch(() => {
        // revert on failure
        setFocusMode(prev);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(prev));
      });
      return next;
    });
  }, []);

  return (
    <FocusModeContext.Provider value={{ focusMode, toggleFocusMode }}>
      {children}
    </FocusModeContext.Provider>
  );
}

export function useFocusMode() {
  return useContext(FocusModeContext);
}
