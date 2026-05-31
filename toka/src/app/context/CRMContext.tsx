import { useMemo, useState, useEffect, useCallback, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Property, Lead, LeadStatus } from "../data";
import { type UpdateLeadDTO } from "../services/lead.service";
import { propertyService, PropertyDTO } from "../services/property.service";
import { unwrapApiData } from "../services/api";
import { notifyApiError } from "../services/errorToast";
import { useAuth } from "./AuthContext";
import { useLeadsContext } from "./LeadsContext";
import { usePropertiesContext } from "./PropertiesContext";
import { useDealsContext } from "./DealsContext";
import { AgentsProvider } from "./AgentsContext";
import { DealChecklistsProvider } from "./DealChecklistsContext";
import { FinanceProvider } from "./FinanceContext";
import { ContractsProvider } from "./ContractsContext";
import { EsteiraDealsProvider } from "./EsteiraDealsContext";
import { EsteiraDealMutationsProvider } from "./EsteiraDealMutationsContext";
import { DealContractMutationsProvider } from "./DealContractMutationsContext";
import { EsteiraDealPipelineProvider } from "./EsteiraDealPipelineContext";
import { CalendarProvider } from "./CalendarContext";
import { MaintenanceProvider } from "./MaintenanceContext";
import { DocumentsProvider } from "./DocumentsContext";
import { AuditLogProvider } from "./AuditLogContext";
import { KeysProvider } from "./KeysContext";
import { InspectionsProvider } from "./InspectionsContext";
import { type AddProposalDTO, type AddSignerDTO, type CreateDealDTO, type CreatePartyDTO, type DealDTO, type DealStatus, type PartyRole, type UpdateDueDiligenceDTO, type UpdateSignerDTO } from "../services/deal.service";

import { fetchLead, leadQueryKey } from "../queries/leads";
import { dealQueryKey, dealsListQueryKey } from "../queries/deals";
import { mapApiLeadToLead } from "../lib/leads/mappers";
import { mapPropertyDtoToProperty } from "../lib/properties/mappers";
import type { DealStage, EsteiraDeal } from "../types/esteiraDeal";

export type { Agent } from "../types/agent";
export type { DealStage, EsteiraDeal } from "../types/esteiraDeal";
export type { Transaction } from "../types/transaction";
export type { AuditLogEntry } from "../types/auditLog";
export type { Contract } from "../types";

import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";


const dealStatusMap: Record<string, DealStatus> = {
 'Em Negociação': 'NEGOTIATION',
 'Proposta': 'PROPOSAL',
 'Análise': 'ANALYSIS',
 'Contrato': 'CONTRACT',
 'Concluído': 'CONVERTED',
 'Perdido': 'CANCELLED'
};

const dealStatusReverseMap: Record<string, DealStage> = {
 'NEGOTIATION': 'Em Negociação',
 'PROPOSAL': 'Proposta',
 'ANALYSIS': 'Análise',
 'CONTRACT': 'Contrato',
 'CONVERTED': 'Concluído',
 'CANCELLED': 'Perdido'
};

const mapDealToEsteiraDeal = (deal: any, properties: Property[], leads: Lead[]): EsteiraDeal => {
 const property = properties.find(p => p.id === deal.property_id);
 const client = leads.find(l => l.id === deal.customer_id);

 // Issue #421 — detecta a contraproposta mais recente em uma única
 // passada. Pegamos a última proposal em COUNTER_OFFER (mais recente por
 // created_at) para que o card mostre o valor atual da negociação. Em
 // 99% dos casos só há uma proposta em COUNTER_OFFER por vez; o
 // .slice().reverse() resolve o edge case de múltiplas (ex.: cliente
 // mandou outra contraproposta antes do operador aceitar).
 const proposals: Array<{ id?: string; status?: string; counter_value?: number; created_at?: string }> =
   Array.isArray(deal.proposals) ? deal.proposals : [];
 const latestCounter = proposals
   .slice()
   .reverse()
   .find((p) => p.status === 'COUNTER_OFFER');
 const hasCounterOffer = !!latestCounter;

 return {
 id: deal.id,
 displayId: deal.display_id,
 client: client?.name || 'Cliente Desconhecido',
 client_email: client?.email || '',
 client_phone: client?.phone || '',
 client_doc: (client as any)?.document || '',
 clientId: client?.id,
 ownerId: deal.owner_id,
 property: property?.title || 'Imóvel Desconhecido',
 propertyId: property?.id,
 type: deal.type === 'SALE' ? 'Venda' : 'Locação',
 value: deal.value,
 stage: dealStatusReverseMap[deal.status] || 'Em Negociação',
 date: new Date(deal.updated_at).toLocaleDateString('pt-BR'),
 created_at: deal.created_at,
 avatarUrl: client?.avatar || '',
 alerts: [],
 brokerId: deal.broker_id,
 hasCounterOffer,
 latestCounterValue: latestCounter?.counter_value,
 latestCounterProposalId: latestCounter?.id,
 };
};

export function CRMProvider({ children }: { children: ReactNode }) {
 return (
  <AuditLogProvider>
   <CRMProviderInner>{children}</CRMProviderInner>
  </AuditLogProvider>
 );
}

function CRMProviderInner({ children }: { children: ReactNode }) {
 const { isAuthenticated, user } = useAuth();
 const queryClient = useQueryClient();
 const {
  leads,
  setLeads,
  addLead,
  updateLead,
  updateLeadStatus,
  inviteClient,
  isRouletteEnabled,
  setIsRouletteEnabled,
  activeRouletteAgents,
  setActiveRouletteAgents,
 } = useLeadsContext();
 const {
  properties,
  setProperties,
  addProperty,
  updateProperty,
  updatePropertyStatus,
  fetchProperties,
 } = usePropertiesContext();
 const {
  dealDTOs,
  fetchDeals: fetchDealDTOs,
  fetchDealById,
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
 // `deals` is derived from `dealDTOs` so the Esteira always reflects the
 // canonical React Query cache (mutations + WS invalidations both target it).
 // Previously kept as a separate useState; that caused drift when other paths
 // (panel useQuery, useEsteiraRealtimeSync) updated the cache without notifying
 // this slice.
 const deals = useMemo<EsteiraDeal[]>(
   () => dealDTOs.map((d) => mapDealToEsteiraDeal(d, properties, leads)),
   [dealDTOs, properties, leads],
 );
 const { can, isLoading: permissionsLoading } = usePermissionsContext();

 useEffect(() => {
    let isMounted = true;
    if (isAuthenticated && user?.current_company_id && !permissionsLoading) {
      const loadInitialData = async () => {
        try {
          if (!isMounted) return;
          if (can("deals:read")) await fetchDeals();
        } catch (e) {
          console.error("Error loading CRM data batches", e);
        }
      };
      
      loadInitialData();
    } else {
      setLeads([]);
 setProperties([]);
    }
    
    return () => {
      isMounted = false;
    };
  }, [can, fetchDeals, isAuthenticated, permissionsLoading, setLeads, setProperties, user?.current_company_id]);

 const fetchDeals = useCallback(async () => {
 try {
 const dealsData = await fetchDealDTOs();
 if (Array.isArray(dealsData)) {
     const dealPropertyIds = Array.from(new Set(dealsData.map(d => d?.property_id).filter(Boolean)));
     const dealLeadIds = Array.from(new Set(dealsData.map(d => d?.customer_id).filter(Boolean)));

     const missingPropertyIds = dealPropertyIds.filter(id => !properties.some(p => p.id === id));
     const missingLeadIds = dealLeadIds.filter(id => !leads.some(l => l.id === id));

     let propertiesForMap = properties;
     let leadsForMap = leads;

     if (missingPropertyIds.length > 0) {
       const fetchedProperties: Property[] = [];
       for (const id of missingPropertyIds) {
         try {
           const res = await propertyService.getById(id);
           const dto = unwrapApiData<PropertyDTO>(res);
           if (dto?.id) fetchedProperties.push(mapPropertyDtoToProperty(dto));
         } catch (e) {
           notifyApiError(e, { context: "Carregar imóvel relacionado", silent: true });
         }
       }
       if (fetchedProperties.length > 0) {
         const existing = new Set(properties.map(p => p.id));
         const toAdd = fetchedProperties.filter(p => !existing.has(p.id));
         if (toAdd.length > 0) {
           setProperties(prev => {
             const prevIds = new Set(prev.map(p => p.id));
             const uniqueToAdd = toAdd.filter(p => !prevIds.has(p.id));
             return uniqueToAdd.length > 0 ? [...prev, ...uniqueToAdd] : prev;
           });
           propertiesForMap = [...properties, ...toAdd];
         }
       }
     }

     if (missingLeadIds.length > 0) {
       const fetchedLeads: Lead[] = [];
       for (const id of missingLeadIds) {
         try {
           const apiLead = await queryClient.fetchQuery({
            queryKey: leadQueryKey(id),
            queryFn: () => fetchLead(id),
           });
           if (apiLead?.id) fetchedLeads.push(mapApiLeadToLead(apiLead));
         } catch (e) {
           notifyApiError(e, { context: "Carregar lead relacionado", silent: true });
         }
       }
       if (fetchedLeads.length > 0) {
         const existing = new Set(leads.map(l => l.id));
         const toAdd = fetchedLeads.filter(l => !existing.has(l.id));
         if (toAdd.length > 0) {
           setLeads(prev => {
             const prevIds = new Set(prev.map(l => l.id));
             const uniqueToAdd = toAdd.filter(l => !prevIds.has(l.id));
             return uniqueToAdd.length > 0 ? [...prev, ...uniqueToAdd] : prev;
           });
           leadsForMap = [...leads, ...toAdd];
         }
       }
     }

 // `deals` is derived from DealsContext.dealDTOs via useMemo. The backfill
 // above ensures properties/leads exist locally before the memo re-runs so
 // labels like "Cliente Desconhecido" / "Imóvel Desconhecido" are avoided.

 }
 } catch (error) {
 console.error("Erro ao buscar deals:", error);
 }
 }, [fetchDealDTOs, leads, properties, queryClient, setLeads, setProperties]);

 const addDeal = useCallback(async (deal: Omit<EsteiraDeal, 'id' | 'date'> & { parties?: CreatePartyDTO[] }) => {
 // Find IDs (try by ID first, then by Name/Title for backward compatibility)
 const property = properties.find(p => p.id === deal.property || p.title === deal.property);
 const client = leads.find(l => l.id === deal.client || l.name === deal.client);

 if (!property || !client) {
 toast.error("Imóvel ou Cliente não encontrado para criar o negócio.");
 return;
 }

 try {
 // Onda 9 — co-corretagem. Para um imóvel/lead compartilhado por um
 // parceiro, os dados do proprietário foram removidos pela projeção de
 // privacidade do backend. Nesse caso pulamos o guard de owner local —
 // o toca-deal resolve o proprietário pelo lado da imobiliária dona.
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
 // Hidrata o owner Party direto do lead já carregado — sem isso o backend
 // depende de uma chamada service-to-service ao toca-crm que pode falhar
 // silenciosamente e deixar "Cadastro pendente" no painel de partes.
 const ownerLead = ownerId ? leads.find((l) => l.id === ownerId) : undefined;
 const dto: CreateDealDTO = {
      type: deal.type === 'Venda' ? 'SALE' : 'RENT',
      property_id: property.id,
      owner_id: ownerId || '',
      customer_id: client.id,
      broker_id: user?.id || 'unknown',
      value: deal.value,
      customer_name: client.name,
      customer_email: client.email,
      customer_account_id: client.accountId,
      customer_role: client.role === 'buyer' ? 'comprador' : (client.role === 'tenant' ? 'locatario' : undefined),
      owner_name: ownerLead?.name || undefined,
      owner_email: ownerLead?.email || undefined,
      owner_phone: ownerLead?.phone || undefined,
      owner_account_id: ownerLead?.accountId || undefined,
    };

    if (deal.parties && deal.parties.length > 0) {
      dto.parties = deal.parties;
    }

 await createDealDTO(dto);
 fetchDeals();
 toast.success("Negócio criado com sucesso!");
 } catch (error: any) {
 console.error("Erro ao criar negócio:", error);
 const raw =
  error.response?.data?.message ||
  error.response?.data?.error ||
  error.message ||
  "Erro ao criar negócio.";
 // Onda 9 — co-corretagem. O backend devolve 403 quando o imóvel/lead
 // pertence a um parceiro e não há parceria ativa que autorize operar
 // (ex.: acordo sem co-corretagem habilitada ou parceria inativa).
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
 }, [createDealDTO, fetchDeals, leads, properties, user?.id]);

 const moveDeal = useCallback(async (id: string, toStage: DealStage) => {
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
    toast.error("É necessário cadastrar o cônjuge (ou marcar “Sem cônjuge”) para as partes primárias antes de avançar.");
    return;
   }
   if (typeof raw === "string" && raw === "all required signers must sign before completing") {
    toast.error("Todos os signatários obrigatórios precisam assinar antes de concluir.");
    return;
   }
   toast.error(raw);
  }
 }, [queryClient, updateDealStatusDTO]);

 const updateDeal = useCallback(async (id: string, updates: Partial<EsteiraDeal>) => {
  if (updates.stage) {
   moveDeal(id, updates.stage);
  }
 }, [moveDeal]);

 const deleteDeal = useCallback(async (id: string) => {
  try {
   await deleteDealDTO(id);
   toast.success("Negócio removido.");
  } catch (error) {
   console.error("Erro ao remover negócio:", error);
   toast.error("Erro ao remover negócio.");
  }
 }, [deleteDealDTO]);

 const addProposal = useCallback(async (dealId: string, proposal: AddProposalDTO) => {
 try {
 await addProposalDTO(dealId, proposal);
 toast.success("Proposta adicionada com sucesso!");
 // Optionally refresh deals if needed, though proposals aren't in the list view
 } catch (error) {
 console.error("Erro ao adicionar proposta:", error);
 toast.error("Erro ao adicionar proposta.");
 }
 }, [addProposalDTO]);

 const updateDueDiligence = useCallback(async (dealId: string, data: UpdateDueDiligenceDTO) => {
 try {
 await updateDueDiligenceDTO(dealId, data);
 toast.success("Due Diligence atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar Due Diligence:", error);
 toast.error("Erro ao atualizar Due Diligence.");
 }
 }, [updateDueDiligenceDTO]);

 const updatePartyDueDiligence = useCallback(async (dealId: string, partyId: string, data: UpdateDueDiligenceDTO) => {
  try {
   await updatePartyDueDiligenceDTO(dealId, partyId, data);
   toast.success("Due Diligence atualizada!");
  } catch (error) {
   console.error("Erro ao atualizar Due Diligence:", error);
   toast.error("Erro ao atualizar Due Diligence.");
  }
 }, [updatePartyDueDiligenceDTO]);

 const addSigner = useCallback(async (dealId: string, signer: AddSignerDTO) => {
 try {
 await addSignerDTO(dealId, signer);
 toast.success("Assinante adicionado!");
 } catch (error) {
 console.error("Erro ao adicionar assinante:", error);
 toast.error("Erro ao adicionar assinante.");
 }
 }, [addSignerDTO]);

 const updateSignerStatus = useCallback(async (dealId: string, signerId: string, status: 'PENDING' | 'SIGNED' | 'REJECTED') => {
 try {
 await updateSignerStatusDTO(dealId, signerId, { status });
 toast.success("Status do assinante atualizado!");
 } catch (error) {
 console.error("Erro ao atualizar status do assinante:", error);
 toast.error("Erro ao atualizar status do assinante.");
 }
 }, [updateSignerStatusDTO]);

 const updateSigner = useCallback(async (dealId: string, signerId: string, dto: UpdateSignerDTO) => {
 try {
 await updateSignerDTO(dealId, signerId, dto);
 } catch (error) {
 notifyApiError(error, { context: 'Atualizar assinante' });
 throw error;
 }
 }, [updateSignerDTO]);

 const inviteSigner = useCallback(async (dealId: string, signerId: string) => {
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
 }, [inviteSignerDTO]);

 const addPartyToDeal = useCallback(async (dealId: string, party: CreatePartyDTO) => {
  try {
   await addPartyDTO(dealId, party);
   toast.success("Parte adicionada!");
  } catch (error) {
   console.error("Erro ao adicionar parte:", error);
   toast.error("Erro ao adicionar parte.");
  }
 }, [addPartyDTO]);

 const removePartyFromDeal = useCallback(async (dealId: string, partyId: string) => {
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
     role === "tenant" ? "Inquilino" :
     role === "buyer" ? "Comprador" :
     role === "owner" ? "Proprietário" :
     role === "guarantor" ? "Fiador/Avalista" :
     role === "witness" ? "Testemunha" :
     role || "parte";
    toast.error(`Não é possível remover o único primário de ${roleLabel}. Defina outra parte como primária antes de remover.`);
    return;
   }
   toast.error(raw);
  }
 }, [removePartyDTO]);

 const setPartyPrimary = useCallback(async (dealId: string, partyId: string) => {
  try {
   await setPartyPrimaryDTO(dealId, partyId);
   toast.success("Parte primária atualizada!");
  } catch (error) {
   console.error("Erro ao atualizar parte primária:", error);
   toast.error("Erro ao atualizar parte primária.");
  }
 }, [setPartyPrimaryDTO]);

 const updateParty = useCallback(async (dealId: string, partyId: string, data: any) => {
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
 }, [updatePartyDTO]);

 const updatePartyRole = useCallback(async (dealId: string, partyId: string, role: PartyRole) => {
  await updateParty(dealId, partyId, { role });
 }, [updateParty]);

 return (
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
              <EsteiraDealsProvider deals={deals}>
               {children}
              </EsteiraDealsProvider>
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
 );
}
