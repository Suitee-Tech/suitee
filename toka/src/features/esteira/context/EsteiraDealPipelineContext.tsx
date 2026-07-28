import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { dealQueryKey, dealsListQueryKey } from "../../../shared/deals/queries";
import { useDealsContext } from "../../../shared/context/DealsContext";
import { useAuth } from "../../../shared/context/AuthContext";
import { useRequestScopeGuard } from "../../../shared/hooks/useRequestScopeGuard";
import type { DealDTO, DealStatus } from "../../../shared/services/deal.service";
import type { DealStage } from "../../../shared/deals/types";
import { moveDealErrorMessage } from "../utils/moveDealError";

type EsteiraDealPipelineContextValue = {
  moveDeal: (id: string, toStage: DealStage) => Promise<void>;
  deleteDeal: (id: string) => Promise<void>;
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

  const moveDeal = useCallback(
    async (id: string, toStage: DealStage) => {
      const isCurrent = beginScopedRequest();
      const status = dealStatusMap[toStage];
      if (!status) return;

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
      } catch (error: any) {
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

  const value = useMemo<EsteiraDealPipelineContextValue>(() => ({ moveDeal, deleteDeal }), [deleteDeal, moveDeal]);
  return <EsteiraDealPipelineContext.Provider value={value}>{children}</EsteiraDealPipelineContext.Provider>;
}

export function useEsteiraDealPipelineContext() {
  const ctx = useContext(EsteiraDealPipelineContext);
  if (!ctx) throw new Error("useEsteiraDealPipelineContext must be used within EsteiraDealPipelineProvider");
  return ctx;
}
