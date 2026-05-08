import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { usePortalWebSocket } from "../usePortalWebSocket";
import { portalKeys } from "./queryKeys";

/**
 * Single subscriber that translates portal websocket events into React Query
 * cache invalidations. Mount once at the top of the portal route tree.
 *
 * Backend → broadcast → invalidation map (toca-comm/internal/service/event_consumer.go):
 *   deal_status_changed   ← deal.status_changed
 *   deal_contract_signed  ← deal.contract.signed
 *   checklist_solicited   ← checklist.solicited
 *   proposal_update       ← proposal.sent / proposal.responded
 */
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
        case "deal_status_changed":
        case "proposal_update":
        case "deal_contract_signed":
          invalidateDealScope(dealId);
          break;
        case "checklist_solicited":
          if (dealId) {
            queryClient.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
          }
          invalidateDealScope(dealId);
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
