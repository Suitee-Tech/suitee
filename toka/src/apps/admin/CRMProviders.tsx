import { useMemo, useCallback, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Property, Lead } from "../../app/data";
import { notifyApiError } from "../../app/services/errorToast";
import { useAuth } from "../../app/context/AuthContext";
import { useLeadsContext } from "../../app/context/LeadsContext";
import { usePropertiesContext } from "../../app/context/PropertiesContext";
import { useDealsContext } from "../../app/context/DealsContext";
import { AgentsProvider } from "../../app/context/AgentsContext";
import { DealChecklistsProvider } from "../../app/context/DealChecklistsContext";
import { FinanceProvider } from "../../app/context/FinanceContext";
import { ContractsProvider } from "../../app/context/ContractsContext";
import { EsteiraDealsProvider } from "../../app/context/EsteiraDealsContext";
import { EsteiraDealMutationsProvider } from "../../app/context/EsteiraDealMutationsContext";
import { DealContractMutationsProvider } from "../../app/context/DealContractMutationsContext";
import { EsteiraDealPipelineProvider } from "../../app/context/EsteiraDealPipelineContext";
import { CalendarProvider } from "../../app/context/CalendarContext";
import { MaintenanceProvider } from "../../app/context/MaintenanceContext";
import { DocumentsProvider } from "../../app/context/DocumentsContext";
import { AuditLogProvider } from "../../app/context/AuditLogContext";
import { KeysProvider } from "../../app/context/KeysContext";
import { InspectionsProvider } from "../../app/context/InspectionsContext";
import { DealsBootstrapProvider } from "../../app/context/DealsBootstrapContext";
import {
  type AddProposalDTO,
  type AddSignerDTO,
  type CreateDealDTO,
  type CreatePartyDTO,
  type DealDTO,
  type DealStatus,
  type PartyRole,
  type UpdateDueDiligenceDTO,
  type UpdateSignerDTO,
} from "../../app/services/deal.service";
import { dealQueryKey, dealsListQueryKey } from "../../app/queries/deals";
import type { DealStage, EsteiraDeal } from "../../app/types/esteiraDeal";

const dealStatusMap: Record<string, DealStatus> = {
  "Em Negociação": "NEGOTIATION",
  Proposta: "PROPOSAL",
  "Análise": "ANALYSIS",
  Contrato: "CONTRACT",
  Concluído: "CONVERTED",
  Perdido: "CANCELLED",
};

const dealStatusReverseMap: Record<string, DealStage> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Perdido",
};

const mapDealToEsteiraDeal = (deal: any, properties: Property[], leads: Lead[]): EsteiraDeal => {
  const property = properties.find((p) => p.id === deal.property_id);
  const client = leads.find((l) => l.id === deal.customer_id);

  const proposals: Array<{ id?: string; status?: string; counter_value?: number; created_at?: string }> =
    Array.isArray(deal.proposals) ? deal.proposals : [];
  const latestCounter = proposals
    .slice()
    .reverse()
    .find((p) => p.status === "COUNTER_OFFER");
  const hasCounterOffer = !!latestCounter;

  return {
    id: deal.id,
    displayId: deal.display_id,
    client: client?.name || "Cliente Desconhecido",
    client_email: client?.email || "",
    client_phone: client?.phone || "",
    client_doc: (client as any)?.document || "",
    clientId: client?.id,
    ownerId: deal.owner_id,
    property: property?.title || "Imóvel Desconhecido",
    propertyId: property?.id,
    type: deal.type === "SALE" ? "Venda" : "Locação",
    value: deal.value,
    stage: dealStatusReverseMap[deal.status] || "Em Negociação",
    date: new Date(deal.updated_at).toLocaleDateString("pt-BR"),
    created_at: deal.created_at,
    avatarUrl: client?.avatar || "",
    alerts: [],
    brokerId: deal.broker_id,
    hasCounterOffer,
    latestCounterValue: latestCounter?.counter_value,
    latestCounterProposalId: latestCounter?.id,
  };
};

export function CRMProviders({ children }: { children: ReactNode }) {
  return (
    <AuditLogProvider>
      <CRMProvidersInner>{children}</CRMProvidersInner>
    </AuditLogProvider>
  );
}

function CRMProvidersInner({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { leads } = useLeadsContext();
  const { properties } = usePropertiesContext();
  const {
    dealDTOs,
    createDeal: createDealDTO,
    deleteDeal: deleteDealDTO,
    updateDealStatus: updateDealStatusDTO,
    addProposal: addProposalDTO,
    updateDueDiligence: updateDueDiligenceDTO,
    updatePartyDueDiligence: updatePartyDueDiligenceDTO,
    addSigner: addSignerDTO,
    updateSignerStatus: updateSignerStatusDTO,
    updateSigner: updateSignerDTO,
    inviteSigner: inviteSignerDTO,
    addParty: addPartyDTO,
    removeParty: removePartyDTO,
    setPartyPrimary: setPartyPrimaryDTO,
    updateParty: updatePartyDTO,
  } = useDealsContext();

  const deals = useMemo<EsteiraDeal[]>(
    () => dealDTOs.map((d) => mapDealToEsteiraDeal(d, properties, leads)),
    [dealDTOs, properties, leads],
  );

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

  const updateDeal = useCallback(
    async (id: string, updates: Partial<EsteiraDeal>) => {
      if (updates.stage) {
        moveDeal(id, updates.stage);
      }
    },
    [moveDeal],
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

  const addProposal = useCallback(
    async (dealId: string, proposal: AddProposalDTO) => {
      try {
        await addProposalDTO(dealId, proposal);
        toast.success("Proposta adicionada com sucesso!");
      } catch (error) {
        console.error("Erro ao adicionar proposta:", error);
        toast.error("Erro ao adicionar proposta.");
      }
    },
    [addProposalDTO],
  );

  const updateDueDiligence = useCallback(
    async (dealId: string, data: UpdateDueDiligenceDTO) => {
      try {
        await updateDueDiligenceDTO(dealId, data);
        toast.success("Due Diligence atualizada!");
      } catch (error) {
        console.error("Erro ao atualizar Due Diligence:", error);
        toast.error("Erro ao atualizar Due Diligence.");
      }
    },
    [updateDueDiligenceDTO],
  );

  const updatePartyDueDiligence = useCallback(
    async (dealId: string, partyId: string, data: UpdateDueDiligenceDTO) => {
      try {
        await updatePartyDueDiligenceDTO(dealId, partyId, data);
        toast.success("Due Diligence atualizada!");
      } catch (error) {
        console.error("Erro ao atualizar Due Diligence:", error);
        toast.error("Erro ao atualizar Due Diligence.");
      }
    },
    [updatePartyDueDiligenceDTO],
  );

  const addSigner = useCallback(
    async (dealId: string, signer: AddSignerDTO) => {
      try {
        await addSignerDTO(dealId, signer);
        toast.success("Assinante adicionado!");
      } catch (error) {
        console.error("Erro ao adicionar assinante:", error);
        toast.error("Erro ao adicionar assinante.");
      }
    },
    [addSignerDTO],
  );

  const updateSignerStatus = useCallback(
    async (dealId: string, signerId: string, status: "PENDING" | "SIGNED" | "REJECTED") => {
      try {
        await updateSignerStatusDTO(dealId, signerId, { status });
        toast.success("Status do assinante atualizado!");
      } catch (error) {
        console.error("Erro ao atualizar status do assinante:", error);
        toast.error("Erro ao atualizar status do assinante.");
      }
    },
    [updateSignerStatusDTO],
  );

  const updateSigner = useCallback(
    async (dealId: string, signerId: string, dto: UpdateSignerDTO) => {
      try {
        await updateSignerDTO(dealId, signerId, dto);
      } catch (error) {
        notifyApiError(error, { context: "Atualizar assinante" });
        throw error;
      }
    },
    [updateSignerDTO],
  );

  const inviteSigner = useCallback(
    async (dealId: string, signerId: string) => {
      try {
        await inviteSignerDTO(dealId, signerId);
        toast.success("Convite enviado com sucesso para o portal do cliente!");
      } catch (error: any) {
        console.error("Erro ao enviar convite:", error);
        const message =
          error.response?.data?.message ||
          error.response?.data?.error ||
          error.message ||
          "Erro ao enviar convite.";
        toast.error(message);
      }
    },
    [inviteSignerDTO],
  );

  const addPartyToDeal = useCallback(
    async (dealId: string, party: CreatePartyDTO) => {
      try {
        await addPartyDTO(dealId, party);
        toast.success("Parte adicionada!");
      } catch (error) {
        console.error("Erro ao adicionar parte:", error);
        toast.error("Erro ao adicionar parte.");
      }
    },
    [addPartyDTO],
  );

  const removePartyFromDeal = useCallback(
    async (dealId: string, partyId: string) => {
      try {
        await removePartyDTO(dealId, partyId);
        toast.success("Parte removida!");
      } catch (error: any) {
        console.error("Erro ao remover parte:", error);
        const raw =
          error.response?.data?.message ||
          error.response?.data?.error ||
          error.message ||
          "Erro ao remover parte.";
        if (typeof raw === "string" && raw.includes("cannot remove the only primary party for role")) {
          const role = raw.split("'")[1] || "";
          const roleLabel =
            role === "tenant"
              ? "Inquilino"
              : role === "buyer"
                ? "Comprador"
                : role === "owner"
                  ? "Proprietário"
                  : role === "guarantor"
                    ? "Fiador/Avalista"
                    : role === "witness"
                      ? "Testemunha"
                      : role || "parte";
          toast.error(
            `Não é possível remover o único primário de ${roleLabel}. Defina outra parte como primária antes de remover.`,
          );
          return;
        }
        toast.error(raw);
      }
    },
    [removePartyDTO],
  );

  const setPartyPrimary = useCallback(
    async (dealId: string, partyId: string) => {
      try {
        await setPartyPrimaryDTO(dealId, partyId);
        toast.success("Parte primária atualizada!");
      } catch (error) {
        console.error("Erro ao atualizar parte primária:", error);
        toast.error("Erro ao atualizar parte primária.");
      }
    },
    [setPartyPrimaryDTO],
  );

  const updateParty = useCallback(
    async (dealId: string, partyId: string, data: any) => {
      try {
        await updatePartyDTO(dealId, partyId, data);
        toast.success("Parte atualizada!");
      } catch (error: any) {
        console.error("Erro ao atualizar parte:", error);
        const message =
          error.response?.data?.message ||
          error.response?.data?.error ||
          error.message ||
          "Erro ao atualizar parte.";
        toast.error(message);
      }
    },
    [updatePartyDTO],
  );

  const updatePartyRole = useCallback(
    async (dealId: string, partyId: string, role: PartyRole) => {
      await updateParty(dealId, partyId, { role });
    },
    [updateParty],
  );

  return (
    <DealsBootstrapProvider>
      <AgentsProvider>
        <DealChecklistsProvider>
          <ContractsProvider>
            <FinanceProvider>
              <CalendarProvider>
                <MaintenanceProvider>
                  <InspectionsProvider>
                    <KeysProvider>
                      <DocumentsProvider>
                        <EsteiraDealPipelineProvider moveDeal={moveDeal} deleteDeal={deleteDeal}>
                          <DealContractMutationsProvider>
                            <EsteiraDealMutationsProvider addDeal={addDeal} updateDeal={updateDeal}>
                              <EsteiraDealsProvider deals={deals}>{children}</EsteiraDealsProvider>
                            </EsteiraDealMutationsProvider>
                          </DealContractMutationsProvider>
                        </EsteiraDealPipelineProvider>
                      </DocumentsProvider>
                    </KeysProvider>
                  </InspectionsProvider>
                </MaintenanceProvider>
              </CalendarProvider>
            </FinanceProvider>
          </ContractsProvider>
        </DealChecklistsProvider>
      </AgentsProvider>
    </DealsBootstrapProvider>
  );
}
