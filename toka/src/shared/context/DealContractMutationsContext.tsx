import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { toast } from "sonner";
import { contractService } from "../services/contract.service";
import type { DealDTO } from "../services/deal.service";
import type { Property } from "../data";
import type { Contract } from "../contracts/types";

type DealContractMutationsContextValue = {
  createContractFromDeal: (dealId: string, data: any) => Promise<Contract | undefined>;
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
  moveDeal: (dealId: string, stage: any) => Promise<unknown>;
  addContract: (contract: Contract) => void;
}) {
  const createContractFromDeal = useCallback(
    async (dealId: string, data: any) => {
      try {
        const deal = await fetchDealById(dealId);
        if (!deal) throw new Error("Deal not found");

        const signers = deal.signers || [];

        const contractData = data || {
          deal_id: dealId,
          type: deal.type === "SALE" ? "venda" : "locacao",
          signatories: signers.map((s: any) => ({
            id: s.id,
            name: s.name,
            email: s.email,
            role: String(s.role || "").toLowerCase(),
            status: "PENDING",
          })),
          content: `Contrato de ${deal.type === "SALE" ? "Venda e Compra" : "Locação"} referente ao imóvel...`,
          start_date: new Date().toISOString(),
          status: "ACTIVE",
        };

        const newApiContract = await contractService.create(contractData as any);
        addContract(newApiContract);

        await moveDeal(dealId, "Concluído" as any);

        if (deal.property_id) {
          await updatePropertyStatus(deal.property_id, deal.type === "SALE" ? "Vendido" : "Alugado");
        }

        toast.success("Contrato gerado com sucesso! Financeiro será gerado automaticamente ao assinar.");
        return newApiContract;
      } catch (error) {
        console.error("Erro ao gerar contrato:", error);
        toast.error("Erro ao gerar contrato.");
      }
    },
    [addContract, fetchDealById, moveDeal, updatePropertyStatus],
  );

  const value = useMemo<DealContractMutationsContextValue>(() => ({ createContractFromDeal }), [createContractFromDeal]);
  return <DealContractMutationsContext.Provider value={value}>{children}</DealContractMutationsContext.Provider>;
}

export function useDealContractMutationsContext() {
  const ctx = useContext(DealContractMutationsContext);
  if (!ctx) throw new Error("useDealContractMutationsContext must be used within DealContractMutationsProvider");
  return ctx;
}
