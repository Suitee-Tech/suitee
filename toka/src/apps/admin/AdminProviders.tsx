import type { ReactNode } from "react";
import { CRMProvider } from "../../app/context/CRMContext";
import { LeadsProvider } from "../../app/context/LeadsContext";
import { PropertiesProvider } from "../../app/context/PropertiesContext";
import { DealsProvider } from "../../app/context/DealsContext";
import { FocusModeProvider } from "../../app/context/FocusModeContext";
import { ViewPreferencesProvider } from "../../app/context/ViewPreferencesContext";
import { AuthProvider } from "../../app/context/AuthContext";
import { PermissionsProvider } from "../../lib/permissions/PermissionsContext";

export function AdminProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <PermissionsProvider>
        <FocusModeProvider>
          <ViewPreferencesProvider>
            <LeadsProvider>
              <PropertiesProvider>
                <DealsProvider>
                  <CRMProvider>{children}</CRMProvider>
                </DealsProvider>
              </PropertiesProvider>
            </LeadsProvider>
          </ViewPreferencesProvider>
        </FocusModeProvider>
      </PermissionsProvider>
    </AuthProvider>
  );
}

