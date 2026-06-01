import type { ReactNode } from "react";
import { AgentsProvider as SharedAgentsProvider } from "../../shared/context/AgentsContext";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "./PermissionsContext";
import { settingsService } from "../services/settings.service";

export { useAgentsContext } from "../../shared/context/AgentsContext";

export function AgentsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const companyId = user?.current_company_id || user?.companies?.[0]?.id || "";

  return (
    <SharedAgentsProvider
      isAuthenticated={isAuthenticated}
      companyId={companyId}
      permissionsLoading={permissionsLoading}
      canReadBrokers={can("brokers:read")}
      listCompanyMembers={settingsService.listCompanyMembers}
      getPermissions={settingsService.getPermissions}
    >
      {children}
    </SharedAgentsProvider>
  );
}
