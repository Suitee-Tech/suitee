import type { ReactNode } from "react";
import { ViewPreferencesProvider as SharedViewPreferencesProvider } from "../../shared/context/ViewPreferencesContext";
import { useAuth } from "./AuthContext";
import { settingsService } from "../services/settings.service";

export { useViewPreferences, useViewPreferencesContext, type ViewPreference, type RemotePreferencesClient } from "../../shared/context/ViewPreferencesContext";

export function ViewPreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return (
    <SharedViewPreferencesProvider
      userId={user?.id}
      remoteClient={{
        getPreferences: settingsService.getPreferences,
        updatePreferences: settingsService.updatePreferences,
      }}
    >
      {children}
    </SharedViewPreferencesProvider>
  );
}

