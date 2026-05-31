import { useCallback, type ReactNode } from "react";
import { LeadsProvider as SharedLeadsProvider } from "../../shared/context/LeadsContext";
import { getCompany } from "../services/auth.service";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { useAuth } from "./AuthContext";

export { useLeadsContext } from "../../shared/context/LeadsContext";

export function LeadsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const role = (user?.permission ?? user?.role ?? "").toLowerCase();

  const resolveSharedCompanyName = useCallback(async (id: string) => {
    const company = await getCompany(id);
    return company.name || "Empresa parceira";
  }, []);

  return (
    <SharedLeadsProvider
      isAuthenticated={isAuthenticated}
      companyId={user?.current_company_id}
      userId={user?.id}
      role={role}
      permissionsLoading={permissionsLoading}
      canReadLeads={can("leads:read")}
      canReadSharedContent={can("shared_content:read")}
      canConfigureRoulette={can("leads:configure_roulette")}
      resolveSharedCompanyName={resolveSharedCompanyName}
    >
      {children}
    </SharedLeadsProvider>
  );
}
