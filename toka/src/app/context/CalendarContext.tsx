import type { ReactNode } from "react";
import { CalendarProvider as SharedCalendarProvider } from "../../shared/context/CalendarContext";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "./PermissionsContext";
import { useAgentsContext } from "./AgentsContext";
import { useLeadsContext } from "./LeadsContext";
import { usePropertiesContext } from "./PropertiesContext";

export { useCalendarContext } from "../../shared/context/CalendarContext";

export function CalendarProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { isLoading: permissionsLoading } = usePermissionsContext();
  const { agents } = useAgentsContext();
  const { properties } = usePropertiesContext();
  const { leads, setLeads } = useLeadsContext();

  const companyId = user?.current_company_id || user?.companies?.[0]?.id || "";

  return (
    <SharedCalendarProvider
      isAuthenticated={isAuthenticated}
      companyId={companyId}
      permissionsLoading={permissionsLoading}
      agents={agents}
      properties={properties}
      leads={leads}
      setLeads={setLeads}
    >
      {children}
    </SharedCalendarProvider>
  );
}
