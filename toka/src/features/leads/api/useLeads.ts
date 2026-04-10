import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { leadService, CreateLeadDTO, UpdateLeadDTO, ApiLead } from "../../../app/services/lead.service";
import { Lead } from "../../../app/data";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { unwrapApiData } from "../../../lib/axios";

const statusMap: Record<string, string> = {
  Novo: 'NEW',
  'Em Contato': 'CONTACTED',
  Qualificado: 'QUALIFIED',
  Proposta: 'PROPOSAL',
  Negociação: 'NEGOTIATION',
  Ganho: 'CONVERTED',
  Perdido: 'LOST'
};

const statusMapReverse: Record<string, any> = {
  NEW: 'Novo',
  CONTACTED: 'Em Contato',
  QUALIFIED: 'Qualificado',
  PROPOSAL: 'Proposta',
  NEGOTIATION: 'Negociação',
  CONVERTED: 'Ganho',
  LOST: 'Perdido'
};

const sourceMap: Record<string, string> = {
  'Site': 'WEBSITE',
  'Indicação': 'REFERRAL',
  'Redes Sociais': 'SOCIAL',
  'Outros': 'OTHER',
  'Manual': 'MANUAL',
  'Campanha': 'CAMPAIGN'
};

const sourceMapReverse: Record<string, any> = {
  WEBSITE: 'Site',
  REFERRAL: 'Indicação',
  SOCIAL: 'Redes Sociais',
  OTHER: 'Outros',
  MANUAL: 'Manual',
  CAMPAIGN: 'Campanha'
};

const roleToLeadType: Record<string, any> = {
  owner: 'captacao',
  buyer: 'compra_venda',
  tenant: 'locacao'
};

export const mapApiLeadToLead = (apiLead: ApiLead): Lead => {
  return {
    id: apiLead.id,
    displayId: apiLead.display_id,
    name: apiLead.name,
    email: apiLead.email,
    phone: apiLead.phone,
    property: apiLead.property_interest?.preferred_location || 'Interesse Geral',
    budget: apiLead.property_interest?.price_range?.max || 0,
    status: statusMapReverse[apiLead.status] || 'Novo',
    avatar: apiLead.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(apiLead.name)}&background=random`,
    date: apiLead.created_at,
    agentId: apiLead.assigned_broker_id,
    role: apiLead.role,
    isClient: apiLead.is_client,
    leadType: apiLead.role ? roleToLeadType[apiLead.role] : undefined,
    source: apiLead.source ? sourceMapReverse[apiLead.source] : undefined,
  };
};

export const useLeads = () => {
  const { currentCompany, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  const leadsQuery = useQuery({
    queryKey: ["leads", currentCompany?.id],
    queryFn: async () => {
      const response = await leadService.getAll();
      const leadsData = unwrapApiData<ApiLead[]>(response);
      return Array.isArray(leadsData) ? leadsData.map(mapApiLeadToLead) : [];
    },
    enabled: !!currentCompany?.id && isAuthenticated,
    staleTime: 1000 * 60 * 5,
  });

  const addLeadMutation = useMutation({
    mutationFn: async (lead: Omit<Lead, "id" | "agentId">) => {
      const leadTypeToRole: Record<string, "owner" | "buyer" | "tenant" | undefined> = {
        captacao: "owner",
        compra_venda: "buyer",
        locacao: "tenant",
      };

      const dto: CreateLeadDTO = {
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        avatar: lead.avatar,
        status: (statusMap[lead.status as string] || "NEW") as any,
        source: (lead.source ? sourceMap[lead.source] || "MANUAL" : "MANUAL") as any,
        assigned_broker_id: undefined, 
        role: lead.leadType ? leadTypeToRole[lead.leadType] : undefined,
        property_interest: {
          type: "OTHER",
          preferred_location: lead.property || "Interesse Geral",
          price_range: { min: 0, max: lead.budget },
        },
      };

      const res = await leadService.create(dto);
      return mapApiLeadToLead(unwrapApiData(res));
    },
    onSuccess: (newLead) => {
      queryClient.invalidateQueries({ queryKey: ["leads"] });
      toast.success(`Lead "${newLead.name}" criado com sucesso!`);
    },
    onError: (error: any) => {
      console.error("Erro ao criar lead:", error);
      if (error.response?.status === 403) {
        toast.error("Sem permissão para adicionar lead. Verifique se está conectado ao seu workspace.");
      } else {
        toast.error("Erro ao adicionar lead. Tente novamente.");
      }
    }
  });

  const updateLeadStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const backendStatus = statusMap[status] || "NEW";
      const res = await leadService.updateStatus(id, backendStatus as any);
      return mapApiLeadToLead(unwrapApiData(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leads"] });
      // Removemos o toast genérico daqui pois alguns lugares já mostram, ou deixamos?
    },
    onError: () => {
      toast.error("Erro ao atualizar status. Tente novamente.");
    }
  });

  const updateLeadMutation = useMutation({
    mutationFn: async ({ id, updates, apiDto }: { id: string; updates: Partial<Lead>, apiDto?: UpdateLeadDTO }) => {
      let dtoToSent: UpdateLeadDTO;
      
      if (apiDto) {
        dtoToSent = apiDto;
      } else {
        dtoToSent = {
          name: updates.name,
          email: updates.email,
          phone: updates.phone,
          status: updates.status ? (statusMap[updates.status as string] || 'NEW') as any : undefined,
          source: updates.source ? (sourceMap[updates.source] || 'MANUAL') as any : undefined,
          assigned_broker_id: updates.agentId,
        };

        if (updates.budget !== undefined || updates.property !== undefined) {
          dtoToSent.property_interest = {
            preferred_location: updates.property,
            price_range: updates.budget !== undefined ? { min: 0, max: updates.budget } : undefined
          };
        }
      }

      const res = await leadService.update(id, dtoToSent);
      return mapApiLeadToLead(unwrapApiData(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leads"] });
      toast.success("Lead atualizado com sucesso!");
    },
    onError: () => {
      toast.error("Erro ao atualizar o lead.");
    }
  });

  return {
    leads: leadsQuery.data || [],
    isLoading: leadsQuery.isLoading,
    isError: leadsQuery.isError,
    addLead: async (lead: Omit<Lead, "id" | "agentId">) => { await addLeadMutation.mutateAsync(lead) },
    updateLeadStatus: async (id: string, status: string) => { await updateLeadStatusMutation.mutateAsync({ id, status }) },
    updateLead: async (id: string, updates: Partial<Lead>, apiDto?: UpdateLeadDTO) => { await updateLeadMutation.mutateAsync({ id, updates, apiDto }) },
    refetch: leadsQuery.refetch,
  };
};
