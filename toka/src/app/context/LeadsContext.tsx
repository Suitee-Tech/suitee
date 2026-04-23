import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Lead, LeadStatus } from "../data";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { leadService, type ApiLead, type CreateLeadDTO, type UpdateLeadDTO } from "../services/lead.service";
import { unwrapApiData } from "../services/api";
import { notifyApiError } from "../services/errorToast";
import { useWsSubscription } from "../hooks/useWsSubscription";
import { fetchLeadsList, leadsListQueryKey } from "../queries/leads";
import { leadSourceToApiLeadSource, leadStatusToApiLeadStatus, mapApiLeadToLead } from "../lib/leads/mappers";
import { parsePhoneBR } from "../utils/masks";

type LeadsContextValue = {
  leads: Lead[];
  setLeads: React.Dispatch<React.SetStateAction<Lead[]>>;
  fetchLeads: () => Promise<void>;
  addLead: (lead: Lead) => Promise<void>;
  updateLead: (id: string, updates: Partial<Lead>, apiDto?: UpdateLeadDTO) => Promise<void>;
  updateLeadStatus: (id: string, status: LeadStatus) => Promise<void>;
  inviteClient: (id: string) => Promise<void>;
  isRouletteEnabled: boolean;
  setIsRouletteEnabled: (enabled: boolean, options?: { assignUnassignedLeads?: boolean }) => Promise<void>;
  activeRouletteAgents: string[];
  setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>>;
};

const LeadsContext = createContext<LeadsContextValue | null>(null);

export function LeadsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [isRouletteEnabled, setIsRouletteEnabledState] = useState(true);
  const [activeRouletteAgents, setActiveRouletteAgentsState] = useState<string[]>([]);

  const fetchLeads = useCallback(async () => {
    const res = await queryClient.fetchQuery({
      queryKey: leadsListQueryKey({ limit: 1000, offset: 0 }),
      queryFn: () => fetchLeadsList({ limit: 1000, offset: 0 }),
    });
    const mapped = Array.isArray(res.data) ? res.data.map(mapApiLeadToLead) : [];
    setLeads(mapped);
  }, [queryClient]);

  const fetchRouletteConfig = useCallback(async () => {
    const config = await leadService.getRouletteConfig();
    if (config) {
      setIsRouletteEnabledState(config.enabled);
      setActiveRouletteAgentsState(config.active_brokers || []);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || permissionsLoading) return;
    if (can("leads:read")) {
      fetchLeads().catch((e) => notifyApiError(e, { context: 'Carregar leads' }));
    }
  }, [can, fetchLeads, isAuthenticated, permissionsLoading]);

  useEffect(() => {
    if (!isAuthenticated || permissionsLoading) return;
    if (can("leads:configure_roulette")) {
      fetchRouletteConfig().catch((e) => notifyApiError(e, { context: 'Carregar roleta', silent: true }));
    }
  }, [can, fetchRouletteConfig, isAuthenticated, permissionsLoading]);

  const handleLeadAssigned = useCallback(
    (event: unknown) => {
      if (!isAuthenticated) return;
      if (!event || typeof event !== "object") return;
      const t = (event as { type?: unknown }).type;
      if (t !== "lead_assigned") return;
      const payload = (event as { payload?: unknown }).payload;
      if (!payload || typeof payload !== "object") return;
      const leadId = (payload as { lead_id?: unknown }).lead_id;
      const brokerId = (payload as { broker_id?: unknown }).broker_id;
      if (typeof leadId !== "string" || typeof brokerId !== "string") return;
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, agentId: brokerId } : l)));
    },
    [isAuthenticated],
  );

  useWsSubscription("lead_assigned", handleLeadAssigned);

  const setIsRouletteEnabled = useCallback(
    async (enabled: boolean, options?: { assignUnassignedLeads?: boolean }) => {
      setIsRouletteEnabledState(enabled);
      try {
        await leadService.updateRouletteConfig({
          enabled,
          assign_unassigned_leads: enabled ? options?.assignUnassignedLeads : undefined,
        });
      } catch (err) {
        notifyApiError(err, { context: 'Atualizar roleta' });
        fetchRouletteConfig().catch((e) => notifyApiError(e, { context: 'Recarregar roleta', silent: true }));
      }
    },
    [fetchRouletteConfig],
  );

  const setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>> = useCallback(
    (action) => {
      setActiveRouletteAgentsState((prev) => {
        const next = typeof action === "function" ? action(prev) : action;
        leadService.updateRouletteConfig({ active_brokers: next }).catch((err) => {
          notifyApiError(err, { context: 'Atualizar corretores da roleta' });
          fetchRouletteConfig().catch((e) => notifyApiError(e, { context: 'Recarregar roleta', silent: true }));
        });
        return next;
      });
    },
    [fetchRouletteConfig],
  );

  const addLead = useCallback(
    async (lead: Lead) => {
      const leadTypeToRole: Record<string, "owner" | "buyer" | "tenant" | undefined> = {
        captacao: "owner",
        compra_venda: "buyer",
        locacao: "tenant",
      };

      const dto: CreateLeadDTO = {
        name: lead.name,
        email: lead.email,
        phone: parsePhoneBR(lead.phone),
        avatar: lead.avatar,
        status: leadStatusToApiLeadStatus[lead.status] as any,
        source: lead.source ? (leadSourceToApiLeadSource[lead.source] as any) : ("MANUAL" as any),
        assigned_broker_id: lead.agentId || undefined,
        role: lead.leadType ? leadTypeToRole[lead.leadType] : undefined,
        property_interest: {
          type: "OTHER",
          preferred_location: lead.property || "Interesse Geral",
          price_range: { min: 0, max: lead.budget },
        },
      };

      const newApiLead = await leadService.create(dto);
      const leadData = unwrapApiData<ApiLead>(newApiLead);
      const newLead = mapApiLeadToLead(leadData);
      setLeads((prev) => [newLead, ...prev]);
      toast.success(`Lead "${newLead.name}" criado com sucesso!`);
    },
    [],
  );

  const updateLead = useCallback(
    async (id: string, updates: Partial<Lead>, apiDto?: UpdateLeadDTO) => {
      setLeads((prev) => prev.map((lead) => (lead.id === id ? { ...lead, ...updates } : lead)));
      try {
        if (apiDto) {
          const normalized = apiDto.phone ? { ...apiDto, phone: parsePhoneBR(apiDto.phone) } : apiDto;
          await leadService.update(id, normalized);
          return;
        }

        const dto: UpdateLeadDTO = {};
        if (updates.name) dto.name = updates.name;
        if (updates.email) dto.email = updates.email;
        if (updates.phone) dto.phone = parsePhoneBR(updates.phone);
        if (updates.source) dto.source = (leadSourceToApiLeadSource[updates.source] || "MANUAL") as any;
        if (updates.status) dto.status = (leadStatusToApiLeadStatus[updates.status] || "NEW") as any;
        if (updates.agentId !== undefined) dto.assigned_broker_id = updates.agentId;

        if (updates.leadType) {
          const leadTypeToRole: Record<string, "owner" | "buyer" | "tenant"> = {
            captacao: "owner",
            compra_venda: "buyer",
            locacao: "tenant",
          };
          dto.role = leadTypeToRole[updates.leadType];
        }

        if (updates.budget !== undefined || updates.property !== undefined) {
          const currentLead = leads.find((l) => l.id === id);
          const isCaptacao = updates.leadType === "captacao" || currentLead?.leadType === "captacao";

          if (isCaptacao) {
            dto.captacao_property_id = updates.property || currentLead?.property;
            dto.role = "owner";
          } else {
            dto.property_interest = {
              type: "OTHER",
              preferred_location: updates.property || currentLead?.property,
              price_range: { min: 0, max: updates.budget || currentLead?.budget || 0 },
            };
          }
        }

        await leadService.update(id, dto);
      } catch (err) {
        notifyApiError(err, { context: 'Atualizar lead' });
        fetchLeads().catch((e) => notifyApiError(e, { context: 'Recarregar leads', silent: true }));
      }
    },
    [fetchLeads, leads],
  );

  const updateLeadStatus = useCallback(
    async (id: string, status: LeadStatus) => {
      setLeads((prev) => prev.map((lead) => (lead.id === id ? { ...lead, status } : lead)));
      try {
        await leadService.updateStatus(id, (leadStatusToApiLeadStatus[status] || "NEW") as any);
      } catch (err) {
        notifyApiError(err, { context: 'Atualizar status do lead' });
        fetchLeads().catch((e) => notifyApiError(e, { context: 'Recarregar leads', silent: true }));
      }
    },
    [fetchLeads],
  );

  const inviteClient = useCallback(async (id: string) => {
    await leadService.inviteClient(id);
    toast.success("Convite enviado com sucesso para o portal do cliente!");
  }, []);

  const value = useMemo<LeadsContextValue>(
    () => ({
      leads,
      setLeads,
      fetchLeads,
      addLead,
      updateLead,
      updateLeadStatus,
      inviteClient,
      isRouletteEnabled,
      setIsRouletteEnabled,
      activeRouletteAgents,
      setActiveRouletteAgents,
    }),
    [
      activeRouletteAgents,
      addLead,
      fetchLeads,
      inviteClient,
      isRouletteEnabled,
      leads,
      setActiveRouletteAgents,
      setIsRouletteEnabled,
      updateLead,
      updateLeadStatus,
    ],
  );

  return <LeadsContext.Provider value={value}>{children}</LeadsContext.Provider>;
}

export function useLeadsContext() {
  const ctx = useContext(LeadsContext);
  if (!ctx) {
    throw new Error("useLeadsContext must be used within LeadsProvider");
  }
  return ctx;
}
