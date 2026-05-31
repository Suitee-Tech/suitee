import type { ReactNode } from "react";
import { CRMProviders } from "./CRMProviders";
import { LeadsProvider } from "../../app/context/LeadsContext";
import { PropertiesProvider } from "../../app/context/PropertiesContext";
import { DealsProvider } from "../../app/context/DealsContext";
import { CurrentUserProvider } from "../../app/context/CurrentUserContext";
import { FocusModeProvider } from "../../app/context/FocusModeContext";
import { ViewPreferencesProvider } from "../../app/context/ViewPreferencesContext";
import { AuthProvider } from "../../app/context/AuthContext";
import { PermissionsProvider } from "../../lib/permissions/PermissionsContext";

export function AdminProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <CurrentUserProvider>
        <PermissionsProvider>
          <FocusModeProvider>
            <ViewPreferencesProvider>
              <LeadsProvider>
                <PropertiesProvider>
                  <DealsProvider>
                    <CRMProviders>{children}</CRMProviders>
                  </DealsProvider>
                </PropertiesProvider>
              </LeadsProvider>
            </ViewPreferencesProvider>
          </FocusModeProvider>
        </PermissionsProvider>
      </CurrentUserProvider>
    </AuthProvider>
  );
}
