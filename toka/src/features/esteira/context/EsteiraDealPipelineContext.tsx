import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { dealQueryKey, dealsListQueryKey } from "../../../shared/deals/queries";
import { useDealsContext } from "../../../shared/context/DealsContext";
import { useAuth } from "../../../shared/context/AuthContext";
import { useRequestScopeGuard } from "../../../shared/hooks/useRequestScopeGuard";
import { blockInvalidationResource, unblockInvalidationResource } from "../../../lib/reactQuery";
import type { DealDTO, DealStatus } from "../../../shared/services/deal.service";
import type { DealStage } from "../../../shared/deals/types";
import { moveDealErrorMessage } from "../utils/moveDealError";

type EsteiraDealPipelineContextValue = {
  moveDeal: (id: string, toStage: DealStage) => Promise<void>;
  deleteDeal: (id: string) => Promise<void>;
  movingDealIds: Set<string>;
};

const EsteiraDealPipelineContext = createContext<EsteiraDealPipelineContextValue | null>(null);

const dealStatusMap: Record<string, DealStatus> = {
  "Em Negociação": "NEGOTIATION",
  Proposta: "PROPOSAL",
  "Análise": "ANALYSIS",
  Contrato: "CONTRACT",
  Concluído: "CONVERTED",
  Perdido: "CANCELLED",
};

export function EsteiraDealPipelineProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { updateDealStatus: updateDealStatusDTO, deleteDeal: deleteDealDTO } = useDealsContext();
  const { user } = useAuth();
  const tenantId = user?.current_company_id;
  const beginScopedRequest = useRequestScopeGuard(tenantId ?? "");

  const movingDealIdsRef = useRef<Set<string>>(new Set());
  const [movingDealIds, setMovingDealIds] = useState<Set<string>>(new Set());

  const moveDeal = useCallback(
    async (id: string, toStage: DealStage) => {
      const isCurrent = beginScopedRequest();
      const status = dealStatusMap[toStage];
      if (!status) return;

      // Block QueryDataSync from invalidating deals queries while this
      // optimistic drag-and-drop is in flight. The invalidation fires a
      // refetch that races with the PATCH response and can return stale data.
      blockInvalidationResource("deals");

      // Track this deal as moving
      movingDealIdsRef.current.add(id);
      setMovingDealIds((prev) => new Set(prev).add(id));

      const detailKey = dealQueryKey(id, tenantId);
      const listKey = dealsListQueryKey(100, 0, tenantId);
      const prevDeal = queryClient.getQueryData<DealDTO>(detailKey);
      const prevList = queryClient.getQueryData<DealDTO[]>(listKey);
      if (prevDeal) {
        queryClient.setQueryData<DealDTO>(detailKey, { ...prevDeal, status });
      }
      if (prevList) {
        queryClient.setQueryData<DealDTO[]>(
          listKey,
          prevList.map((d) => (d.id === id ? { ...d, status } : d)),
        );
      }

      try {
        await updateDealStatusDTO(id, { status });
        // Cancel any refetch of the deals list triggered by QueryDataSync
        // (60ms debounce) while the PATCH was in flight. The refetch would
        // return stale data and overwrite our cache. Re-set with confirmed data.
        await queryClient.cancelQueries({ queryKey: listKey });
        const confirmed = queryClient.getQueryData<DealDTO>(detailKey);
        if (confirmed) {
          queryClient.setQueryData<DealDTO[]>(listKey, (prev) => {
            if (!Array.isArray(prev)) return prev;
            return prev.map((d) => (d.id === id ? confirmed : d));
          });
        }
        // Success — remove from React state immediately (hides loading indicator)
        setMovingDealIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        // Delay clearing the ref and unblocking invalidation so any
        // debounced refetch can still be handled correctly.
        setTimeout(() => {
          movingDealIdsRef.current.delete(id);
          unblockInvalidationResource("deals");
        }, 300);
      } catch (error: any) {
        // Unblock immediately on error so subsequent operations work normally
        unblockInvalidationResource("deals");
        if (!isCurrent()) return;
        console.error("Erro ao mover negócio:", error);
        if (prevDeal !== undefined) queryClient.setQueryData(detailKey, prevDeal);
        if (prevList !== undefined) queryClient.setQueryData(listKey, prevList);
        const raw =
          error.response?.data?.message ||
          error.response?.data?.error ||
          error.message ||
          "";
        toast.error(moveDealErrorMessage(raw, prevDeal, status));
        setMovingDealIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setTimeout(() => {
          movingDealIdsRef.current.delete(id);
        }, 300);
      }
    },
    [beginScopedRequest, queryClient, tenantId, updateDealStatusDTO],
  );

  const deleteDeal = useCallback(
    async (id: string) => {
      const isCurrent = beginScopedRequest();
      try {
        await deleteDealDTO(id);
        if (isCurrent()) toast.success("Negócio removido.");
      } catch (error) {
        if (!isCurrent()) return;
        console.error("Erro ao remover negócio:", error);
        toast.error("Erro ao remover negócio.");
      }
    },
    [beginScopedRequest, deleteDealDTO],
  );

  const value = useMemo<EsteiraDealPipelineContextValue>(() => ({ moveDeal, deleteDeal, movingDealIds }), [deleteDeal, moveDeal, movingDealIds]);
  return <EsteiraDealPipelineContext.Provider value={value}>{children}</EsteiraDealPipelineContext.Provider>;
}

export function useEsteiraDealPipelineContext() {
  const ctx = useContext(EsteiraDealPipelineContext);
  if (!ctx) throw new Error("useEsteiraDealPipelineContext must be used within EsteiraDealPipelineProvider");
  return ctx;
}
