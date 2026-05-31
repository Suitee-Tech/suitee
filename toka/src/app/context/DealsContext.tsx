import type { ReactNode } from "react";
import { DealsProvider as SharedDealsProvider } from "../../shared/context/DealsContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { useAuth } from "./AuthContext";

export { useDealsContext } from "../../shared/context/DealsContext";

export function DealsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  return (
    <SharedDealsProvider
      isAuthenticated={isAuthenticated}
      companyId={user?.current_company_id}
      permissionsLoading={permissionsLoading}
      canReadDeals={can("deals:read")}
    >
      {children}
    </SharedDealsProvider>
  );
}
