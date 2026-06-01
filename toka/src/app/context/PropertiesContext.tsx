import { useCallback, type ReactNode } from "react";
import type { Property } from "../data";
import { PropertiesProvider as SharedPropertiesProvider } from "../../shared/context/PropertiesContext";
import { getCompany } from "../services/auth.service";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { useAuth } from "./AuthContext";
import { useLeadsContext } from "./LeadsContext";

export { usePropertiesContext } from "../../shared/context/PropertiesContext";

export function PropertiesProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();
  const { leads, updateLead } = useLeadsContext();

  const companyId = user?.current_company_id;
  const shouldFetch = can("properties:read") || can("deals:read") || can("deals:write") || can("shared_content:read");

  const resolveSharedCompanyName = useCallback(async (id: string) => {
    const company = await getCompany(id);
    return company.name || "Empresa parceira";
  }, []);

  const onPropertyCreated = useCallback(
    async (created: Property, draft: Omit<Property, "id">) => {
      const owners = draft.owners || [];
      if (owners.length === 0) return;

      for (const owner of owners) {
        const ownerLead = leads.find((l) => l.id === owner.id);
        if (ownerLead && ownerLead.property !== created.id) {
          await updateLead(owner.id, { property: created.id, leadType: "captacao" });
        }
      }
    },
    [leads, updateLead],
  );

  return (
    <SharedPropertiesProvider
      isAuthenticated={isAuthenticated}
      companyId={companyId}
      permissionsLoading={permissionsLoading}
      shouldFetch={shouldFetch}
      canReadSharedContent={can("shared_content:read")}
      resolveSharedCompanyName={resolveSharedCompanyName}
      onPropertyCreated={onPropertyCreated}
    >
      {children}
    </SharedPropertiesProvider>
  );
}
