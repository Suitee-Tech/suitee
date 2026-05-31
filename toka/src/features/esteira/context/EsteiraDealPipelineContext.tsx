import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { dealQueryKey, dealsListQueryKey } from "../../../shared/deals/queries";
import { useDealsContext } from "../../../shared/context/DealsContext";
import type { DealDTO, DealStatus } from "../../../shared/services/deal.service";
import type { DealStage } from "../../../shared/deals/types";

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

  const moveDeal = useCallback(
    async (id: string, toStage: DealStage) => {
      const status = dealStatusMap[toStage];
      if (!status) return;

      const prevDeal = queryClient.getQueryData<DealDTO>(dealQueryKey(id));
      const prevList = queryClient.getQueryData<DealDTO[]>(dealsListQueryKey());
      if (prevDeal) {
        queryClient.setQueryData<DealDTO>(dealQueryKey(id), { ...prevDeal, status });
      }
      if (prevList) {
        queryClient.setQueryData<DealDTO[]>(
          dealsListQueryKey(),
          prevList.map((d) => (d.id === id ? { ...d, status } : d)),
        );
      }

      try {
        await updateDealStatusDTO(id, { status });
      } catch (error: any) {
        console.error("Erro ao mover negócio:", error);
        if (prevDeal !== undefined) queryClient.setQueryData(dealQueryKey(id), prevDeal);
        if (prevList !== undefined) queryClient.setQueryData(dealsListQueryKey(), prevList);
        const raw =
          error.response?.data?.message ||
          error.response?.data?.error ||
          error.message ||
          "Erro ao atualizar etapa.";
        if (typeof raw === "string" && raw === "proposal must be accepted before advancing") {
          toast.error("A proposta precisa estar aprovada pelas partes antes de avançar.");
          return;
        }
        if (typeof raw === "string" && raw === "proposal must be accepted by all required parties") {
          toast.error("Todas as partes obrigatórias precisam aceitar a proposta antes de avançar.");
          return;
        }
        if (typeof raw === "string" && raw === "spouse required before advancing") {
          toast.error(
            "É necessário cadastrar o cônjuge (ou marcar “Sem cônjuge”) para as partes primárias antes de avançar.",
          );
          return;
        }
        if (typeof raw === "string" && raw === "all required signers must sign before completing") {
          toast.error("Todos os signatários obrigatórios precisam assinar antes de concluir.");
          return;
        }
        toast.error(raw);
      }
    },
    [queryClient, updateDealStatusDTO],
  );

  const deleteDeal = useCallback(
    async (id: string) => {
      try {
        await deleteDealDTO(id);
        toast.success("Negócio removido.");
      } catch (error) {
        console.error("Erro ao remover negócio:", error);
        toast.error("Erro ao remover negócio.");
      }
    },
    [deleteDealDTO],
  );

  const value = useMemo<EsteiraDealPipelineContextValue>(() => ({ moveDeal, deleteDeal }), [deleteDeal, moveDeal]);
  return <EsteiraDealPipelineContext.Provider value={value}>{children}</EsteiraDealPipelineContext.Provider>;
}

export function useEsteiraDealPipelineContext() {
  const ctx = useContext(EsteiraDealPipelineContext);
  if (!ctx) throw new Error("useEsteiraDealPipelineContext must be used within EsteiraDealPipelineProvider");
  return ctx;
}
