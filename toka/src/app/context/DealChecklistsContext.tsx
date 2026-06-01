import type { ReactNode } from "react";
import { DealChecklistsProvider as SharedDealChecklistsProvider } from "../../shared/context/DealChecklistsContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { useAuth } from "./AuthContext";
import { useDealsContext } from "./DealsContext";

export { useDealChecklistsContext } from "../../shared/context/DealChecklistsContext";

export function DealChecklistsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();
  const {
    dealDTOs,
    fetchDealById,
    initChecklist,
    addChecklistItem,
    removeChecklistItem,
    updateChecklistItemStatus,
    solicitChecklistItem,
  } = useDealsContext();

  return (
    <SharedDealChecklistsProvider
      isAuthenticated={isAuthenticated}
      companyId={user?.current_company_id}
      canReadDeals={can("deals:read")}
      permissionsLoading={permissionsLoading}
      dealDTOs={dealDTOs}
      fetchDealById={fetchDealById}
      initChecklist={initChecklist}
      addChecklistItem={addChecklistItem}
      removeChecklistItem={removeChecklistItem}
      updateChecklistItemStatus={updateChecklistItemStatus}
      solicitChecklistItem={solicitChecklistItem}
    >
      {children}
    </SharedDealChecklistsProvider>
  );
}
