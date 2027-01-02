import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { toast } from "sonner";
import { contractService } from "../services/contract.service";
import type { DealDTO } from "../services/deal.service";
import type { Property } from "../data";
import type { Contract, CreateContractRequest } from "../contracts/types";

type DealContractMutationsContextValue = {
  createContractFromDeal: (dealId: string, data?: CreateContractRequest) => Promise<Contract>;
};

const DealContractMutationsContext = createContext<DealContractMutationsContextValue | null>(null);

export function DealContractMutationsProvider({
  children,
  fetchDealById,
  updatePropertyStatus,
  moveDeal,
  addContract,
}: {
  children: ReactNode;
  fetchDealById: (dealId: string) => Promise<DealDTO | null | undefined>;
  updatePropertyStatus: (id: string, status: Property["status"]) => Promise<boolean>;
  moveDeal: (dealId: string, stage: any, options?: { suppressErrorToast?: boolean; rethrow?: boolean }) => Promise<unknown>;
  addContract: (contract: Contract) => void;
}) {
  const createContractFromDeal = useCallback(
    async (dealId: string, data?: CreateContractRequest): Promise<Contract> => {
      const deal = await fetchDealById(dealId);
      if (!deal) throw new Error("Deal not found");

      const signers = deal.signers || [];

      const contractData: CreateContractRequest = data || {
        deal_id: dealId,
        type: deal.type === "SALE" ? "venda" : "locacao",
        signatories: signers.map((s) => ({
          id: s.id,
          name: s.name,
          email: s.email,
          role: String(s.role || "").toLowerCase(),
        })),
        content: `Contrato de ${deal.type === "SALE" ? "Venda e Compra" : "Locação"} referente ao imóvel...`,
        start_date: new Date().toISOString(),
      };

      // Failures from contract creation must reach the caller so it can show
      // the backend validation message instead of a generic success/failure mix.
      const newApiContract = await contractService.create(contractData);
      addContract(newApiContract);

      // Avança para "Contrato" se o negócio ainda estava antes dessa etapa.
      // Nunca tenta mover para "Concluído" nem marcar o imóvel como Vendido/Alugado
      // na geração da minuta — isso só pode acontecer após a conclusão da assinatura.
      try {
        if (deal.status !== "CONVERTED" && deal.status !== "CONTRACT") {
          await moveDeal(dealId, "Contrato" as any, { suppressErrorToast: true, rethrow: true });
        }
      } catch (error) {
        const detail = error instanceof Error && error.message.trim() ? ` ${error.message.trim()}` : "";
        toast.warning(
          `Minuta gerada com sucesso, mas o negócio permaneceu na etapa atual.${detail}`,
        );
      }

      return newApiContract;
    },
    [addContract, fetchDealById, moveDeal],
  );

  const value = useMemo<DealContractMutationsContextValue>(() => ({ createContractFromDeal }), [createContractFromDeal]);
  return <DealContractMutationsContext.Provider value={value}>{children}</DealContractMutationsContext.Provider>;
}

export function useDealContractMutationsContext() {
  const ctx = useContext(DealContractMutationsContext);
  if (!ctx) throw new Error("useDealContractMutationsContext must be used within DealContractMutationsProvider");
  return ctx;
}
