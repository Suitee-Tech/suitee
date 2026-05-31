import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Lead, LeadStatus } from "../data";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { leadService, type ApiLead, type CreateLeadDTO, type UpdateLeadDTO } from "../services/lead.service";
import { partnershipService } from "../services/partnership.service";
import { unwrapApiData } from "../services/api";
import { notifyApiError } from "../services/errorToast";
import { useWsSubscription } from "../hooks/useWsSubscription";
import { fetchLeadsList, leadsListQueryKey } from "../queries/leads";
import { apiLeadStatusToLeadStatus, leadSourceToApiLeadSource, leadStatusToApiLeadStatus, mapApiLeadToLead } from "../lib/leads/mappers";
import { mapSharedLeadsToLeads, mergeOwnedAndShared } from "../lib/partnerships/sharedContent";
import { parsePhoneBR } from "../utils/masks";
import { wsManager } from "../lib/ws/wsManager";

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
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [isRouletteEnabled, setIsRouletteEnabledState] = useState(true);
  const [activeRouletteAgents, setActiveRouletteAgentsState] = useState<string[]>([]);

  const role = (user?.permission ?? user?.role ?? "").toLowerCase();
  const isAdmin = role.includes("admin") || role.includes("owner") || role.includes("gestor") || role.includes("operacoes");

  const pendingLeadRefreshes = useRef<Map<string, number[]>>(new Map());

  const clearPendingRefresh = useCallback((leadId: string) => {
    const timers = pendingLeadRefreshes.current.get(leadId);
    if (timers && timers.length) {
      timers.forEach((t) => window.clearTimeout(t));
    }
    pendingLeadRefreshes.current.delete(leadId);
  }, []);

  const fetchLeads = useCallback(async () => {
    const res = await queryClient.fetchQuery({
      queryKey: leadsListQueryKey({ limit: 1000, offset: 0 }),
      queryFn: () => fetchLeadsList({ limit: 1000, offset: 0 }),
    });
    const mapped = Array.isArray(res.data) ? res.data.map(mapApiLeadToLead) : [];

    // Onda 9 — leads compartilhados por parceiros (co-corretagem). Só com
    // `shared_content:read`. Fundimos na lista (dedup por id; os próprios
    // têm precedência). Falha do compartilhado é tolerada.
    if (can("shared_content:read")) {
      try {
        const shared = await partnershipService.getAllSharedLeads();
        const sharedMapped = await mapSharedLeadsToLeads(shared);
        setLeads(mergeOwnedAndShared(mapped, sharedMapped));
        return;
      } catch (e) {
        notifyApiError(e, { context: "Carregar leads compartilhados", silent: true });
      }
    }
    setLeads(mapped);
  }, [can, queryClient]);

  const upsertLeadFromApi = useCallback(
    (apiLead: ApiLead) => {
      const mapped = mapApiLeadToLead(apiLead);
      queryClient.setQueryData(["lead", apiLead.id], (prev: any) => {
        const current = prev && typeof prev === "object" ? prev : null;
        if (!current) return apiLead;
        const nextAssigned = (apiLead as any)?.assigned_broker_id;
        const prevAssigned = (current as any)?.assigned_broker_id;
        if ((nextAssigned === undefined || nextAssigned === null || String(nextAssigned) === "") && prevAssigned) {
          return { ...apiLead, assigned_broker_id: prevAssigned };
        }
        return apiLead;
      });
      queryClient.setQueryData(leadsListQueryKey({ limit: 1000, offset: 0 }), (prev: any) => {
        const current = prev && typeof prev === "object" ? prev : null;
        const data: ApiLead[] = Array.isArray(current?.data) ? current.data : [];
        const exists = data.some((l) => l.id === apiLead.id);
        const nextData = exists
          ? data.map((l) => {
              if (l.id !== apiLead.id) return l;
              const nextAssigned = (apiLead as any)?.assigned_broker_id;
              const prevAssigned = (l as any)?.assigned_broker_id;
              if ((nextAssigned === undefined || nextAssigned === null || String(nextAssigned) === "") && prevAssigned) {
                return { ...apiLead, assigned_broker_id: prevAssigned };
              }
              return apiLead;
            })
          : [apiLead, ...data];
        if (!current) {
          return { data: nextData, total: nextData.length, page: 1, limit: 1000 };
        }
        const total = typeof current.total === "number" ? (exists ? current.total : current.total + 1) : nextData.length;
        return { ...current, data: nextData, total };
      });

      setLeads((prev) => {
        const exists = prev.some((l) => l.id === mapped.id);
        if (!exists) return [mapped, ...prev];
        return prev.map((l) => {
          if (l.id !== mapped.id) return l;
          const next = { ...l, ...mapped };
          if ((!mapped.agentId || String(mapped.agentId).trim() === "") && l.agentId) {
            next.agentId = l.agentId;
          }
          return next;
        });
      });
    },
    [queryClient],
  );

  const fetchRouletteConfig = useCallback(async () => {
    const config = await leadService.getRouletteConfig();
    if (config) {
      setIsRouletteEnabledState(config.enabled);
      setActiveRouletteAgentsState(config.active_brokers || []);
    }
  }, []);

  useEffect(() => {
    return () => {
      for (const [leadId] of pendingLeadRefreshes.current.entries()) {
        clearPendingRefresh(leadId);
      }
    };
  }, [clearPendingRefresh]);

  // Drop stale per-company state and cached queries when the active company changes.
  // Without this, switching companies would briefly show the previous tenant's leads
  // until the next fetch resolves, and React Query could even serve cached results
  // because the query keys do not include the company id.
  const previousCompanyId = useRef<string | undefined>(user?.current_company_id);
  useEffect(() => {
    const next = user?.current_company_id;
    const prev = previousCompanyId.current;
    if (prev && next && prev !== next) {
      setLeads([]);
      setIsRouletteEnabledState(true);
      setActiveRouletteAgentsState([]);
      for (const [leadId] of pendingLeadRefreshes.current.entries()) {
        clearPendingRefresh(leadId);
      }
      queryClient.removeQueries({ queryKey: ["leads"] });
      queryClient.removeQueries({ queryKey: ["lead"] });
    }
    previousCompanyId.current = next;
  }, [clearPendingRefresh, queryClient, user?.current_company_id]);

  useEffect(() => {
    if (isAuthenticated) return;
    setLeads([]);
    setIsRouletteEnabledState(true);
    setActiveRouletteAgentsState([]);
    for (const [leadId] of pendingLeadRefreshes.current.entries()) {
      clearPendingRefresh(leadId);
    }
    queryClient.removeQueries({ queryKey: ["leads"] });
    queryClient.removeQueries({ queryKey: ["lead"] });
  }, [clearPendingRefresh, isAuthenticated, queryClient]);

  useEffect(() => {
    if (!isAuthenticated || permissionsLoading) return;
    const prevConnected = { current: wsManager.getIsConnected() };
    const id = wsManager.subscribeStatus((connected) => {
      if (connected && !prevConnected.current) {
        if (can("leads:read") || can("shared_content:read")) {
          fetchLeads().catch(() => {});
        }
        if (can("leads:configure_roulette")) {
          fetchRouletteConfig().catch(() => {});
        }
      }
      prevConnected.current = connected;
    });
    return () => wsManager.unsubscribeStatus(id);
  }, [can, fetchLeads, fetchRouletteConfig, isAuthenticated, permissionsLoading, user?.current_company_id]);

  useEffect(() => {
    if (!isAuthenticated || permissionsLoading) return;
    if (can("leads:read") || can("shared_content:read")) {
      fetchLeads().catch((e) => notifyApiError(e, { context: 'Carregar leads' }));
    }
  }, [can, fetchLeads, isAuthenticated, permissionsLoading, user?.current_company_id]);

  useEffect(() => {
    if (!isAuthenticated || permissionsLoading) return;
    if (can("leads:configure_roulette")) {
      fetchRouletteConfig().catch((e) => notifyApiError(e, { context: 'Carregar roleta', silent: true }));
    }
  }, [can, fetchRouletteConfig, isAuthenticated, permissionsLoading, user?.current_company_id]);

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
      const stage = (payload as { stage?: unknown; status?: unknown }).stage ?? (payload as { stage?: unknown; status?: unknown }).status;
      if (typeof leadId !== "string" || typeof brokerId !== "string") return;

      clearPendingRefresh(leadId);

      const nextStatus =
        typeof stage === "string" && apiLeadStatusToLeadStatus[stage]
          ? apiLeadStatusToLeadStatus[stage]
          : undefined;

      setLeads((prev) => {
        const exists = prev.some((l) => l.id === leadId);
        if (!exists) return prev;
        return prev.map((l) => (l.id === leadId ? { ...l, agentId: brokerId, status: nextStatus ?? l.status } : l));
      });

      queryClient.setQueryData(["lead", leadId], (prev: any) => {
        const current = prev && typeof prev === "object" ? prev : null;
        if (!current) return prev;
        return { ...current, assigned_broker_id: brokerId, status: typeof stage === "string" ? stage : current.status };
      });

      if (!isAdmin && brokerId !== user?.id) return;
      const hasLocally = leads.some((l) => l.id === leadId);
      if (!hasLocally) {
        leadService
          .getById(leadId)
          .then((apiLead) => upsertLeadFromApi(apiLead))
          .catch(() => {});
      }
    },
    [clearPendingRefresh, isAuthenticated, isAdmin, leads, queryClient, upsertLeadFromApi, user?.id],
  );

  useWsSubscription("lead_assigned", handleLeadAssigned);

  const handleLeadCreated = useCallback(
    (event: unknown) => {
      if (!isAuthenticated) return;
      if (!can("leads:read")) return;
      if (!event || typeof event !== "object") return;
      const t = (event as { type?: unknown }).type;
      if (t !== "lead_created") return;
      const payload = (event as { payload?: unknown }).payload;
      if (!payload || typeof payload !== "object") return;

      const leadId = (payload as { lead_id?: unknown }).lead_id;
      const assignedBrokerID = (payload as { assigned_broker_id?: unknown }).assigned_broker_id;
      if (typeof leadId !== "string") return;

      if (!isAdmin && typeof assignedBrokerID === "string" && assignedBrokerID !== user?.id) return;
      if (leads.some((l) => l.id === leadId)) return;

      clearPendingRefresh(leadId);
      const timers: number[] = [];
      const schedule = (attempt: number) => {
        const delay = Math.min(10_000, 700 * 2 ** attempt);
        const t = window.setTimeout(() => {
          leadService
            .getById(leadId)
            .then((apiLead) => {
              upsertLeadFromApi(apiLead);
              const assigned = (apiLead as any)?.assigned_broker_id;
              if (assigned) {
                clearPendingRefresh(leadId);
                return;
              }
              if (attempt < 5) schedule(attempt + 1);
            })
            .catch(() => {
              if (attempt < 5) schedule(attempt + 1);
            });
        }, delay);
        timers.push(t);
        pendingLeadRefreshes.current.set(leadId, timers);
      };

      schedule(0);
    },
    [can, clearPendingRefresh, isAdmin, isAuthenticated, leads, upsertLeadFromApi, user?.id],
  );

  useWsSubscription("lead_created", handleLeadCreated);

  const handleLeadStatusChanged = useCallback(
    (event: unknown) => {
      if (!isAuthenticated) return;
      if (!event || typeof event !== "object") return;
      const t = (event as { type?: unknown }).type;
      if (t !== "lead_status_changed") return;
      const payload = (event as { payload?: unknown }).payload;
      if (!payload || typeof payload !== "object") return;
      const leadId = (payload as { lead_id?: unknown }).lead_id;
      const newStatus = (payload as { new_status?: unknown }).new_status;
      if (typeof leadId !== "string" || typeof newStatus !== "string") return;
      const mapped = apiLeadStatusToLeadStatus[newStatus];
      if (!mapped) return;

      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: mapped } : l)));
      queryClient.setQueryData(["lead", leadId], (prev: any) => {
        const current = prev && typeof prev === "object" ? prev : null;
        if (!current) return prev;
        return { ...current, status: newStatus };
      });
    },
    [isAuthenticated, queryClient],
  );

  useWsSubscription("lead_status_changed", handleLeadStatusChanged);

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
        qualification: {},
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
