import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { portalKeys } from "./queryKeys";
import { usePortalWebSocket } from "./usePortalWebSocket";

export function usePortalRealtimeSync() {
  const { onMessage } = usePortalWebSocket();
  const queryClient = useQueryClient();

  useEffect(() => {
    return onMessage((type, payload) => {
      const dealId: string | undefined = payload?.deal_id;

      const invalidateDealScope = (id?: string) => {
        if (!id) {
          queryClient.invalidateQueries({ queryKey: portalKeys.deals() });
          return;
        }
        queryClient.invalidateQueries({ queryKey: portalKeys.deal(id) });
        queryClient.invalidateQueries({ queryKey: portalKeys.deals() });
      };

      switch (type) {
        // PortalDealsContext already debounces deals() + deal(id) invalidation for
        // deal_status_changed, proposal_update, checklist_solicited and signature_update;
        // here we only refresh checklist state and show user-facing notifications.
        case "deal_status_changed":
        case "proposal_update":
          if (dealId) {
            queryClient.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
          }
          break;
        case "deal_contract_signed":
        case "due_diligence_updated":
        case "checklist_updated":
          if (dealId) {
            queryClient.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
          }
          invalidateDealScope(dealId);
          break;
        case "checklist_solicited":
          if (dealId) {
            queryClient.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
          }
          if (payload?.item_name) {
            toast.info(`Documento solicitado: ${payload.item_name}`);
          }
          break;
        default:
          break;
      }
    });
  }, [onMessage, queryClient]);
}
