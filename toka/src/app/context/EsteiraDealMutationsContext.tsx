import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "./AuthContext";
import { useDealsContext } from "./DealsContext";
import { useLeadsContext } from "./LeadsContext";
import { usePropertiesContext } from "./PropertiesContext";
import { useEsteiraDealPipelineContext } from "./EsteiraDealPipelineContext";
import type { CreateDealDTO, CreatePartyDTO } from "../services/deal.service";
import type { EsteiraDeal } from "../types/esteiraDeal";

type EsteiraDealMutationsContextValue = {
  addDeal: (deal: Omit<EsteiraDeal, "id" | "date"> & { parties?: CreatePartyDTO[] }) => Promise<void>;
  updateDeal: (id: string, updates: Partial<EsteiraDeal>) => Promise<void>;
};

const EsteiraDealMutationsContext = createContext<EsteiraDealMutationsContextValue | null>(null);

export function EsteiraDealMutationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { leads } = useLeadsContext();
  const { properties } = usePropertiesContext();
  const { createDeal: createDealDTO } = useDealsContext();
  const { moveDeal } = useEsteiraDealPipelineContext();

  const addDeal = useCallback(
    async (deal: Omit<EsteiraDeal, "id" | "date"> & { parties?: CreatePartyDTO[] }) => {
      const property = properties.find((p) => p.id === deal.property || p.title === deal.property);
      const client = leads.find((l) => l.id === deal.client || l.name === deal.client);

      if (!property || !client) {
        toast.error("Imóvel ou Cliente não encontrado para criar o negócio.");
        return;
      }

      try {
        const isCoBrokering = !!property.sharedFrom || !!client.sharedFrom;
        const ownerId = property.ownerId || property.owners?.[0]?.id;
        if (!ownerId && !isCoBrokering) {
          toast.error("Imóvel sem proprietário vinculado. Cadastre um proprietário antes de criar o negócio.");
          return;
        }
        if (!deal.value || deal.value <= 0) {
          toast.error("O valor do negócio precisa ser maior que zero.");
          return;
        }

        const ownerLead = ownerId ? leads.find((l) => l.id === ownerId) : undefined;
        const dto: CreateDealDTO = {
          type: deal.type === "Venda" ? "SALE" : "RENT",
          property_id: property.id,
          owner_id: ownerId || "",
          customer_id: client.id,
          broker_id: user?.id || "unknown",
          value: deal.value,
          customer_name: client.name,
          customer_email: client.email,
          customer_account_id: client.accountId,
          customer_role:
            client.role === "buyer" ? "comprador" : client.role === "tenant" ? "locatario" : undefined,
          owner_name: ownerLead?.name || undefined,
          owner_email: ownerLead?.email || undefined,
          owner_phone: ownerLead?.phone || undefined,
          owner_account_id: ownerLead?.accountId || undefined,
        };

        if (deal.parties && deal.parties.length > 0) {
          dto.parties = deal.parties;
        }

        await createDealDTO(dto);
        toast.success("Negócio criado com sucesso!");
      } catch (error: any) {
        console.error("Erro ao criar negócio:", error);
        const raw =
          error.response?.data?.message ||
          error.response?.data?.error ||
          error.message ||
          "Erro ao criar negócio.";
        if (error.response?.status === 403) {
          toast.error(
            "Você não tem permissão para iniciar este negócio. A parceria de co-corretagem com a imobiliária dona não está ativa.",
          );
          return;
        }
        if (typeof raw === "string" && raw.includes("CreateDealRequest.Value") && raw.includes("required")) {
          toast.error("Informe o valor do negócio para criar a proposta.");
          return;
        }
        if (typeof raw === "string" && raw.includes("CreateDealRequest.Value") && raw.includes("gt=0")) {
          toast.error("O valor do negócio precisa ser maior que zero.");
          return;
        }
        toast.error(raw);
      }
    },
    [createDealDTO, leads, properties, user?.id],
  );

  const updateDeal = useCallback(
    async (id: string, updates: Partial<EsteiraDeal>) => {
      if (updates.stage) {
        await moveDeal(id, updates.stage);
      }
    },
    [moveDeal],
  );

  const value = useMemo<EsteiraDealMutationsContextValue>(() => ({ addDeal, updateDeal }), [addDeal, updateDeal]);
  return <EsteiraDealMutationsContext.Provider value={value}>{children}</EsteiraDealMutationsContext.Provider>;
}

export function useEsteiraDealMutationsContext() {
  const ctx = useContext(EsteiraDealMutationsContext);
  if (!ctx) throw new Error("useEsteiraDealMutationsContext must be used within EsteiraDealMutationsProvider");
  return ctx;
}
