import type { ReactNode } from "react";
import { ContractsProvider as SharedContractsProvider } from "../../shared/context/ContractsContext";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

export { useContractsContext } from "../../shared/context/ContractsContext";

export function ContractsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();
  const companyId = user?.current_company_id || user?.companies?.[0]?.id;

  return (
    <SharedContractsProvider
      isAuthenticated={isAuthenticated}
      companyId={companyId}
      permissionsLoading={permissionsLoading}
      canReadContracts={can("contracts:read")}
    >
      {children}
    </SharedContractsProvider>
  );
}
