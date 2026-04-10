import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { dealService, CreateDealDTO, UpdateDealStatusDTO, AddProposalDTO, UpdateDueDiligenceDTO, AddSignerDTO, ChecklistItemDTO, DealDTO } from "../../../app/services/deal.service";
import { EsteiraDeal, DealStage, DocumentChecklistItem, ChecklistItemStatus, ChecklistTemplateId, DEFAULT_CHECKLIST_TEMPLATES } from "../../../app/data";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { unwrapApiData } from "../../../lib/axios";
import { useProperties } from "../../properties/api/useProperties";
import { useLeads } from "../../leads/api/useLeads";

export const dealStatusMap: Record<string, any> = {
  'Em Negociação': 'NEGOTIATION',
  'Proposta': 'PROPOSAL',
  'Análise': 'ANALYSIS',
  'Contrato': 'CONTRACT',
  'Concluído': 'CONVERTED',
  'Cancelado': 'CANCELLED'
};

export const dealStatusReverseMap: Record<string, DealStage> = {
  'NEGOTIATION': 'Em Negociação',
  'PROPOSAL': 'Proposta',
  'ANALYSIS': 'Análise',
  'CONTRACT': 'Contrato',
  'CONVERTED': 'Concluído',
  'CANCELLED': 'Cancelado'
};

export const mapDealToEsteiraDeal = (deal: DealDTO, properties: any[], leads: any[]): EsteiraDeal => {
  const property = properties.find(p => p.id === deal.property_id);
  const client = leads.find(l => l.id === deal.customer_id);

  return {
    id: deal.id,
    displayId: deal.display_id,
    client: client?.name || 'Cliente Desconhecido',
    client_email: client?.email || '',
    client_phone: client?.phone || '',
    client_doc: client?.document || '',
    clientId: client?.id,
    property: property?.title || 'Imóvel Desconhecido',
    propertyId: property?.id,
    type: deal.type === 'SALE' ? 'Venda' : 'Locação',
    value: deal.value,
    stage: dealStatusReverseMap[deal.status] || 'Em Negociação',
    date: new Date(deal.updated_at).toLocaleDateString('pt-BR'),
    created_at: deal.created_at,
    avatarUrl: client?.avatar || '',
    alerts: [],
    brokerId: deal.broker_id
  };
};

export const mapChecklistDtoToLocal = (dto: ChecklistItemDTO): DocumentChecklistItem => ({
  id: dto.id,
  name: dto.name,
  category: dto.category as DocumentChecklistItem['category'],
  status: dto.status.toLowerCase() as ChecklistItemStatus,
  required: dto.required,
  description: dto.description,
  rejectionReason: dto.rejection_reason,
  uploadedAt: dto.uploaded_at,
  reviewedAt: dto.reviewed_at,
  solicited: dto.solicited,
  solicitedAt: dto.solicited_at,
});

export const useDeals = () => {
  const { currentCompany, isAuthenticated, user } = useAuth();
  const queryClient = useQueryClient();
  const { properties } = useProperties();
  const { leads } = useLeads();

  const dealsQuery = useQuery({
    queryKey: ["deals", currentCompany?.id],
    queryFn: async () => {
      const response = await dealService.getAll();
      const dealsData = unwrapApiData<DealDTO[]>(response);
      return Array.isArray(dealsData) ? dealsData : [];
    },
    enabled: !!currentCompany?.id && isAuthenticated,
    staleTime: 1000 * 60 * 5,
  });

  const deals = (dealsQuery.data || []).map((d) => mapDealToEsteiraDeal(d, properties, leads));

  const checklists = (dealsQuery.data || []).reduce((acc, deal) => {
    if (deal.checklist && Array.isArray(deal.checklist)) {
      acc[deal.id] = deal.checklist.map(mapChecklistDtoToLocal);
    }
    return acc;
  }, {} as Record<string, DocumentChecklistItem[]>);

  const addDealMutation = useMutation({
    mutationFn: async (deal: Omit<EsteiraDeal, "id" | "date">) => {
      const dto: CreateDealDTO = {
        type: deal.type === 'Venda' ? 'SALE' : 'RENT',
        property_id: deal.propertyId || '',
        customer_id: deal.clientId || '',
        owner_id: '', 
        broker_id: user?.id || '',
        value: deal.value
      };
      const response = await dealService.create(dto);
      return unwrapApiData(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Negócio criado na esteira!");
    },
    onError: () => toast.error("Erro ao criar negócio.")
  });

  const updateDealMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<EsteiraDeal> }) => {
      if (updates.stage) {
        const status = dealStatusMap[updates.stage];
        if (status) {
          await dealService.updateStatus(id, { status });
        }
      }
      return true;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Negócio atualizado com sucesso!");
    },
    onError: () => toast.error("Erro ao atualizar negócio.")
  });

  const deleteDealMutation = useMutation({
    mutationFn: async (id: string) => {
      await dealService.delete(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Negócio excluído com sucesso!");
    },
    onError: () => toast.error("Erro ao excluir negócio.")
  });

  const moveDealMutation = useMutation({
    mutationFn: async ({ id, toStage }: { id: string; toStage: DealStage }) => {
      const status = dealStatusMap[toStage];
      if (status) {
        await dealService.updateStatus(id, { status });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Negócio movido com sucesso!");
    },
    onError: () => toast.error("Erro ao mover negócio.")
  });

  const addProposalMutation = useMutation({
    mutationFn: async ({ dealId, proposal }: { dealId: string; proposal: AddProposalDTO }) => {
      await dealService.addProposal(dealId, proposal);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Proposta registrada!");
    },
    onError: () => toast.error("Erro ao adicionar proposta.")
  });

  const updateDueDiligenceMutation = useMutation({
    mutationFn: async ({ dealId, data }: { dealId: string; data: UpdateDueDiligenceDTO }) => {
      await dealService.updateDueDiligence(dealId, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Análise de crédito atualizada!");
    },
    onError: () => toast.error("Erro ao atualizar análise.")
  });

  const addSignerMutation = useMutation({
    mutationFn: async ({ dealId, signer }: { dealId: string; signer: AddSignerDTO }) => {
      await dealService.addSigner(dealId, signer);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Assinante adicionado!");
    },
    onError: () => toast.error("Erro ao adicionar assinante.")
  });

  const updateSignerStatusMutation = useMutation({
    mutationFn: async ({ dealId, signerId, status }: { dealId: string; signerId: string; status: 'PENDING' | 'SIGNED' | 'REJECTED' }) => {
      await dealService.updateSignerStatus(dealId, signerId, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Status do assinante atualizado!");
    },
    onError: () => toast.error("Erro ao atualizar assinante.")
  });

  // Checklist specific actions
  const initDealChecklist = async (dealId: string, templateId: ChecklistTemplateId) => {
    const template = DEFAULT_CHECKLIST_TEMPLATES[templateId];
    if (template) {
      try {
        await dealService.initChecklist(dealId, {
          items: template.items.map(item => ({
            name: item.name,
            category: item.category as any,
            required: item.required,
            description: item.description,
          }))
        });
        queryClient.invalidateQueries({ queryKey: ["deals"] });
        toast.success(`Checklist "${template.label}" aplicado!`);
      } catch (e) {
        toast.error("Erro ao aplicar checklist na API.");
      }
    }
  };

  const addChecklistItem = async (dealId: string, item: { name: string; category: DocumentChecklistItem['category']; required: boolean; description?: string }) => {
    try {
      await dealService.addChecklistItem(dealId, {
        name: item.name,
        category: item.category as any,
        required: item.required,
        description: item.description,
      });
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success(`"${item.name}" adicionado.`);
    } catch (e) {
      toast.error("Erro ao adicionar item.");
    }
  };

  const removeChecklistItem = async (dealId: string, itemId: string) => {
    try {
      await dealService.removeChecklistItem(dealId, itemId);
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Item removido.");
    } catch (e) {
      toast.error("Erro ao remover item.");
    }
  };

  const updateChecklistItemStatus = async (dealId: string, itemId: string, status: ChecklistItemStatus, reason?: string) => {
    try {
      await dealService.updateChecklistItemStatus(dealId, itemId, {
        status: status.toUpperCase() as any,
        rejection_reason: reason
      });
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Status do item atualizado.");
    } catch (e) {
      toast.error("Erro ao atualizar status.");
    }
  };

  const solicitChecklistItem = async (dealId: string, itemId: string) => {
    try {
      await dealService.solicitChecklistItem(dealId, itemId);
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      toast.success("Item solicitado via WhatsApp!");
    } catch (e) {
      toast.error("Erro ao solicitar item.");
    }
  };

  const solicitAllPending = async (dealId: string) => {
    const items = checklists[dealId] || [];
    const pendingItems = items.filter(i => i.status === 'pending' && !i.solicited);
    for (const item of pendingItems) {
      try {
        await dealService.solicitChecklistItem(dealId, item.id);
      } catch (e) {}
    }
    queryClient.invalidateQueries({ queryKey: ["deals"] });
    toast.success("Documentos pendentes solicitados!");
  };

  const updateChecklistFromDeal = (dealId: string, dealData: any) => {
    queryClient.invalidateQueries({ queryKey: ["deals"] });
  };

  return {
    deals,
    dealChecklists: checklists,
    isLoading: dealsQuery.isLoading,
    isError: dealsQuery.isError,
    addDeal: async (deal: Omit<EsteiraDeal, "id" | "date">) => { await addDealMutation.mutateAsync(deal) },
    updateDeal: async (id: string, updates: Partial<EsteiraDeal>) => { await updateDealMutation.mutateAsync({ id, updates }) },
    deleteDeal: async (id: string) => { await deleteDealMutation.mutateAsync(id) },
    moveDeal: async (id: string, toStage: DealStage) => { await moveDealMutation.mutateAsync({ id, toStage }) },
    addProposal: async (dealId: string, proposal: AddProposalDTO) => { await addProposalMutation.mutateAsync({ dealId, proposal }) },
    updateDueDiligence: async (dealId: string, data: UpdateDueDiligenceDTO) => { await updateDueDiligenceMutation.mutateAsync({ dealId, data }) },
    addSigner: async (dealId: string, signer: AddSignerDTO) => { await addSignerMutation.mutateAsync({ dealId, signer }) },
    updateSignerStatus: async (dealId: string, signerId: string, status: 'PENDING' | 'SIGNED' | 'REJECTED') => { await updateSignerStatusMutation.mutateAsync({ dealId, signerId, status }) },
    initDealChecklist,
    addChecklistItem,
    removeChecklistItem,
    updateChecklistItemStatus,
    solicitChecklistItem,
    solicitAllPending,
    updateChecklistFromDeal,
    refetch: dealsQuery.refetch,
  };
};
