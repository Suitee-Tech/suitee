import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Lead, LeadStatus, SharedFrom } from "../data";
import { leadService, type ApiLead, type CreateLeadDTO, type UpdateLeadDTO } from "../services/lead.service";
import { partnershipService, type SharedLead } from "../services/partnership.service";
import { unwrapApiData } from "../services/api";
import { notifyApiError } from "../services/errorToast";
import { useWsSubscription } from "../ws/useWsSubscription";
import { fetchLeadsList, leadQueryKey, leadsListQueryKey } from "../leads/queries";
import { apiLeadStatusToLeadStatus, leadSourceToApiLeadSource, leadStatusToApiLeadStatus, mapApiLeadToLead } from "../lib/leads/mappers";
import { parsePhoneBR } from "../utils/masks";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
import { useRequestScopeGuard } from "../hooks/useRequestScopeGuard";

type LeadsContextValue = {
  leads: Lead[];
  setLeads: React.Dispatch<React.SetStateAction<Lead[]>>;
  fetchLeads: () => Promise<void>;
  addLead: (lead: Lead) => Promise<void>;
  updateLead: (id: string, updates: Partial<Lead>, apiDto?: UpdateLeadDTO) => Promise<void>;
  updateLeadStatus: (id: string, status: LeadStatus) => Promise<void>;
  inviteClient: (id: string) => Promise<void>;
  isRouletteEnabled: boolean;
  isRouletteMutationPending: boolean;
  setIsRouletteEnabled: (enabled: boolean, options?: { assignUnassignedLeads?: boolean }) => Promise<void>;
  activeRouletteAgents: string[];
  setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>>;
  movingLeadIds: Set<string>;
};

const LeadsContext = createContext<LeadsContextValue | null>(null);

const companyNamePromiseCache = new Map<string, Promise<string>>();

async function resolveCompanyName(companyId: string, resolver?: (companyId: string) => Promise<string>): Promise<string> {
  if (!companyId || !resolver) return "Empresa parceira";
  const cached = companyNamePromiseCache.get(companyId);
  if (cached) return cached;

  const promise = resolver(companyId)
    .then((name) => name || "Empresa parceira")
    .catch(() => {
      companyNamePromiseCache.delete(companyId);
      return "Empresa parceira";
    });

  companyNamePromiseCache.set(companyId, promise);
  return promise;
}

async function mapSharedLeadsToLeads(shared: SharedLead[], resolver?: (companyId: string) => Promise<string>): Promise<Lead[]> {
  if (!Array.isArray(shared) || shared.length === 0) return [];

  const uniqueCompanyIds = Array.from(new Set(shared.map((s) => s.source_company_id).filter(Boolean)));
  const nameById = new Map<string, string>();
  await Promise.all(
    uniqueCompanyIds.map(async (id) => {
      nameById.set(id, await resolveCompanyName(id, resolver));
    }),
  );

  return shared.map((item) => {
    const companyName =
      item.source_company_name?.trim() || nameById.get(item.source_company_id) || "Empresa parceira";
    const sharedFrom: SharedFrom = {
      partnershipId: item.partnership_id,
      companyId: item.source_company_id,
      companyName,
    };
    return { ...mapApiLeadToLead(item.lead), sharedFrom };
  });
}

function mergeOwnedAndShared<T extends { id: string }>(owned: T[], shared: T[]): T[] {
  if (shared.length === 0) return owned;
  const ownedIds = new Set(owned.map((item) => item.id));
  const extras = shared.filter((item) => !ownedIds.has(item.id));
  return [...owned, ...extras];
}

export function LeadsProvider({
  children,
  isAuthenticated,
  companyId,
  userId,
  role,
  permissionsLoading,
  canReadLeads,
  canReadSharedContent,
  canConfigureRoulette,
  resolveSharedCompanyName,
}: {
  children: ReactNode;
  isAuthenticated: boolean;
  companyId?: string;
  userId?: string;
  role?: string;
  permissionsLoading: boolean;
  canReadLeads: boolean;
  canReadSharedContent: boolean;
  canConfigureRoulette: boolean;
  resolveSharedCompanyName?: (companyId: string) => Promise<string>;
}) {
  const queryClient = useQueryClient();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [isRouletteEnabled, setIsRouletteEnabledState] = useState(true);
  const [isRouletteMutationPending, setIsRouletteMutationPending] = useState(false);

  const movingLeadIdsRef = useRef<Set<string>>(new Set());
  const [movingLeadIds, setMovingLeadIds] = useState<Set<string>>(new Set());
  const leadsRef = useRef(leads);
  leadsRef.current = leads;
  const [activeRouletteAgents, setActiveRouletteAgentsState] = useState<string[]>([]);
  const beginScopedRequest = useRequestScopeGuard(`${isAuthenticated}:${companyId ?? ""}`);
  const leadMutationGenerationRef = useRef<Map<string, number>>(new Map());
  const leadStatusMutationQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const rouletteEnabledRef = useRef(isRouletteEnabled);
  const rouletteMutationPromiseRef = useRef<Promise<void> | null>(null);

  const lowerRole = String(role || "").toLowerCase();
  const isAdmin = lowerRole.includes("admin") || lowerRole.includes("owner") || lowerRole.includes("gestor") || lowerRole.includes("operacoes");

  const pendingLeadRefreshes = useRef<Map<string, number[]>>(new Map());

  useEffect(() => {
    rouletteEnabledRef.current = isRouletteEnabled;
  }, [isRouletteEnabled]);

  const beginLeadMutation = useCallback((leadId: string) => {
    const generation = (leadMutationGenerationRef.current.get(leadId) ?? 0) + 1;
    leadMutationGenerationRef.current.set(leadId, generation);
    return generation;
  }, []);

  const isLatestLeadMutation = useCallback(
    (leadId: string, generation: number) => leadMutationGenerationRef.current.get(leadId) === generation,
    [],
  );

  const clearPendingRefresh = useCallback((leadId: string) => {
    const timers = pendingLeadRefreshes.current.get(leadId);
    if (timers && timers.length) {
      timers.forEach((t) => window.clearTimeout(t));
    }
    pendingLeadRefreshes.current.delete(leadId);
  }, []);

  const fetchLeads = useCallback(async () => {
    const isCurrent = beginScopedRequest();

    // Snapshot the moving IDs BEFORE the network request so the 300ms
    // delayed clear in updateLeadStatus doesn't race with fetchQuery.
    const movingIds = new Set(movingLeadIdsRef.current);

    const res = await queryClient.fetchQuery({
      queryKey: leadsListQueryKey({ limit: 1000, offset: 0 }, companyId),
      queryFn: () => fetchLeadsList({ limit: 1000, offset: 0 }),
      staleTime: 0,
    });
    const mapped = Array.isArray(res.data) ? res.data.map(mapApiLeadToLead) : [];

    // Preserve optimistic state for leads currently being moved via drag-and-drop
    if (movingIds.size > 0) {
      const optimisticLeads = leadsRef.current;
      for (let i = 0; i < mapped.length; i++) {
        if (movingIds.has(mapped[i].id)) {
          const optimistic = optimisticLeads.find((l) => l.id === mapped[i].id);
          if (optimistic) mapped[i] = optimistic;
        }
      }
    }

    if (canReadSharedContent) {
      try {
        const shared = await partnershipService.getAllSharedLeads();
        const sharedMapped = await mapSharedLeadsToLeads(shared, resolveSharedCompanyName);
        if (!isCurrent()) return;
        setLeads(mergeOwnedAndShared(mapped, sharedMapped));
        return;
      } catch (e) {
        if (!isCurrent()) return;
        notifyApiError(e, { context: "Carregar leads compartilhados", silent: true });
      }
    }
    if (!isCurrent()) return;
    setLeads(mapped);
  }, [beginScopedRequest, canReadSharedContent, companyId, queryClient, resolveSharedCompanyName]);

  const upsertLeadFromApi = useCallback(
    (apiLead: ApiLead) => {
      const mapped = mapApiLeadToLead(apiLead);
      queryClient.setQueryData(leadQueryKey(apiLead.id, companyId), (prev: any) => {
        const current = prev && typeof prev === "object" ? prev : null;
        if (!current) return apiLead;
        const nextAssigned = (apiLead as any)?.assigned_broker_id;
        const prevAssigned = (current as any)?.assigned_broker_id;
        if ((nextAssigned === undefined || nextAssigned === null || String(nextAssigned) === "") && prevAssigned) {
          return { ...apiLead, assigned_broker_id: prevAssigned };
        }
        return apiLead;
      });
      queryClient.setQueryData(leadsListQueryKey({ limit: 1000, offset: 0 }, companyId), (prev: any) => {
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
    [companyId, queryClient],
  );

  const fetchRouletteConfig = useCallback(async () => {
    const isCurrent = beginScopedRequest();
    const config = await leadService.getRouletteConfig();
    if (config && isCurrent()) {
      setIsRouletteEnabledState(config.enabled);
      setActiveRouletteAgentsState(config.active_brokers || []);
    }
  }, [beginScopedRequest]);

  const reconcileLeadData = useCallback(async () => {
    // Skip full refetch while any lead is being moved via drag-and-drop.
    // upsertLeadFromApi already updated state + cache with the server response.
    if (movingLeadIdsRef.current.size > 0) {
      // Still refresh roulette (it doesn't affect card positions)
      if (canConfigureRoulette) fetchRouletteConfig().catch(() => {});
      return;
    }
    const requests: Promise<void>[] = [];
    if (canReadLeads || canReadSharedContent) requests.push(fetchLeads());
    if (canConfigureRoulette) requests.push(fetchRouletteConfig());
    await Promise.all(requests);
  }, [canConfigureRoulette, canReadLeads, canReadSharedContent, fetchLeads, fetchRouletteConfig]);

  useDataChangeRefresh(["leads", "roulette", "partnerships"], reconcileLeadData, {
    enabled: isAuthenticated && !permissionsLoading && (canReadLeads || canReadSharedContent || canConfigureRoulette),
  });

  useEffect(() => {
    return () => {
      for (const [leadId] of pendingLeadRefreshes.current.entries()) {
        clearPendingRefresh(leadId);
      }
    };
  }, [clearPendingRefresh]);

  const previousCompanyId = useRef<string | undefined>(companyId);
  useEffect(() => {
    const prev = previousCompanyId.current;
    if (prev && companyId && prev !== companyId) {
      setLeads([]);
      setIsRouletteEnabledState(true);
      setIsRouletteMutationPending(false);
      setActiveRouletteAgentsState([]);
      leadMutationGenerationRef.current.clear();
      rouletteMutationPromiseRef.current = null;
      for (const [leadId] of pendingLeadRefreshes.current.entries()) {
        clearPendingRefresh(leadId);
      }
      queryClient.removeQueries({ queryKey: ["leads"] });
      queryClient.removeQueries({ queryKey: ["lead"] });
    }
    previousCompanyId.current = companyId;
  }, [clearPendingRefresh, companyId, queryClient]);

  useEffect(() => {
    if (isAuthenticated) return;
    setLeads([]);
    setIsRouletteEnabledState(true);
    setIsRouletteMutationPending(false);
    setActiveRouletteAgentsState([]);
    leadMutationGenerationRef.current.clear();
    rouletteMutationPromiseRef.current = null;
    for (const [leadId] of pendingLeadRefreshes.current.entries()) {
      clearPendingRefresh(leadId);
    }
    queryClient.removeQueries({ queryKey: ["leads"] });
    queryClient.removeQueries({ queryKey: ["lead"] });
  }, [clearPendingRefresh, isAuthenticated, queryClient]);

  useEffect(() => {
    if (!isAuthenticated || permissionsLoading) return;
    if (canReadLeads || canReadSharedContent) {
      fetchLeads().catch((e) => notifyApiError(e, { context: "Carregar leads" }));
    }
  }, [canReadLeads, canReadSharedContent, fetchLeads, isAuthenticated, permissionsLoading, companyId]);

  useEffect(() => {
    if (!isAuthenticated || permissionsLoading) return;
    if (canConfigureRoulette) {
      fetchRouletteConfig().catch((e) => notifyApiError(e, { context: "Carregar roleta", silent: true }));
    }
  }, [canConfigureRoulette, fetchRouletteConfig, isAuthenticated, permissionsLoading, companyId]);

  const handleLeadAssigned = useCallback(
    (event: unknown) => {
      const isCurrent = beginScopedRequest();
      if (!isCurrent()) return;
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
        typeof stage === "string" && apiLeadStatusToLeadStatus[stage] ? apiLeadStatusToLeadStatus[stage] : undefined;

      setLeads((prev) => {
        const exists = prev.some((l) => l.id === leadId);
        if (!exists) return prev;
        return prev.map((l) => (l.id === leadId ? { ...l, agentId: brokerId, status: nextStatus ?? l.status } : l));
      });

      queryClient.setQueryData(leadQueryKey(leadId, companyId), (prev: any) => {
        const current = prev && typeof prev === "object" ? prev : null;
        if (!current) return prev;
        return { ...current, assigned_broker_id: brokerId, status: typeof stage === "string" ? stage : current.status };
      });

      if (!isAdmin && brokerId !== userId) return;
      const hasLocally = leads.some((l) => l.id === leadId);
      if (!hasLocally) {
        leadService
          .getById(leadId)
          .then((apiLead) => {
            if (isCurrent()) upsertLeadFromApi(apiLead);
          })
          .catch(() => { });
      }
    },
    [beginScopedRequest, clearPendingRefresh, companyId, isAdmin, isAuthenticated, leads, queryClient, upsertLeadFromApi, userId],
  );

  useWsSubscription("lead_assigned", handleLeadAssigned);

  const handleLeadCreated = useCallback(
    (event: unknown) => {
      const isCurrent = beginScopedRequest();
      if (!isCurrent()) return;
      if (!isAuthenticated) return;
      if (!canReadLeads) return;
      if (!event || typeof event !== "object") return;
      const t = (event as { type?: unknown }).type;
      if (t !== "lead_created") return;
      const payload = (event as { payload?: unknown }).payload;
      if (!payload || typeof payload !== "object") return;

      const leadId = (payload as { lead_id?: unknown }).lead_id;
      const assignedBrokerID = (payload as { assigned_broker_id?: unknown }).assigned_broker_id;
      if (typeof leadId !== "string") return;

      if (!isAdmin && typeof assignedBrokerID === "string" && assignedBrokerID !== userId) return;
      if (leads.some((l) => l.id === leadId)) return;

      clearPendingRefresh(leadId);
      const timers: number[] = [];
      const schedule = (attempt: number) => {
        if (!isCurrent()) {
          clearPendingRefresh(leadId);
          return;
        }
        const delay = Math.min(10_000, 700 * 2 ** attempt);
        const t = window.setTimeout(() => {
          if (!isCurrent()) {
            clearPendingRefresh(leadId);
            return;
          }
          leadService
            .getById(leadId)
            .then((apiLead) => {
              if (!isCurrent()) {
                clearPendingRefresh(leadId);
                return;
              }
              upsertLeadFromApi(apiLead);
              const assigned = (apiLead as any)?.assigned_broker_id;
              if (assigned) {
                clearPendingRefresh(leadId);
                return;
              }
              if (attempt < 5) schedule(attempt + 1);
            })
            .catch(() => {
              if (!isCurrent()) {
                clearPendingRefresh(leadId);
              } else if (attempt < 5) {
                schedule(attempt + 1);
              }
            });
        }, delay);
        timers.push(t);
        pendingLeadRefreshes.current.set(leadId, timers);
      };

      schedule(0);
    },
    [beginScopedRequest, canReadLeads, clearPendingRefresh, isAdmin, isAuthenticated, leads, upsertLeadFromApi, userId],
  );

  useWsSubscription("lead_created", handleLeadCreated);

  const handleLeadStatusChanged = useCallback(
    (event: unknown) => {
      const isCurrent = beginScopedRequest();
      if (!isCurrent()) return;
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
      queryClient.setQueryData(leadQueryKey(leadId, companyId), (prev: any) => {
        const current = prev && typeof prev === "object" ? prev : null;
        if (!current) return prev;
        return { ...current, status: newStatus };
      });
    },
    [beginScopedRequest, companyId, isAuthenticated, queryClient],
  );

  useWsSubscription("lead_status_changed", handleLeadStatusChanged);

  const setIsRouletteEnabled = useCallback(
    (enabled: boolean, options?: { assignUnassignedLeads?: boolean }) => {
      if (rouletteMutationPromiseRef.current) return rouletteMutationPromiseRef.current;

      const isCurrent = beginScopedRequest();
      const previousEnabled = rouletteEnabledRef.current;
      setIsRouletteEnabledState(enabled);
      rouletteEnabledRef.current = enabled;
      setIsRouletteMutationPending(true);

      const mutationPromise = (async () => {
        try {
          const config = await leadService.updateRouletteConfig({
            enabled,
            assign_unassigned_leads: enabled ? options?.assignUnassignedLeads : undefined,
          });
          if (!isCurrent()) return;
          setIsRouletteEnabledState(config.enabled);
          rouletteEnabledRef.current = config.enabled;
          setActiveRouletteAgentsState(config.active_brokers || []);
        } catch (err) {
          if (!isCurrent()) return;
          setIsRouletteEnabledState(previousEnabled);
          rouletteEnabledRef.current = previousEnabled;
          notifyApiError(err, { context: "Atualizar roleta" });
          throw err;
        }
      })();

      rouletteMutationPromiseRef.current = mutationPromise;

      mutationPromise.finally(() => {
        if (rouletteMutationPromiseRef.current === mutationPromise) {
          rouletteMutationPromiseRef.current = null;
          if (isCurrent()) setIsRouletteMutationPending(false);
        }
      });

      return mutationPromise;
    },
    [beginScopedRequest],
  );

  const setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>> = useCallback(
    (action) => {
      const isCurrent = beginScopedRequest();
      setActiveRouletteAgentsState((prev) => {
        const next = typeof action === "function" ? action(prev) : action;
        leadService.updateRouletteConfig({ active_brokers: next }).catch((err) => {
          if (!isCurrent()) return;
          notifyApiError(err, { context: "Atualizar corretores da roleta" });
          fetchRouletteConfig().catch((e) => notifyApiError(e, { context: "Recarregar roleta", silent: true }));
        });
        return next;
      });
    },
    [beginScopedRequest, fetchRouletteConfig],
  );

  const addLead = useCallback(
    async (lead: Lead) => {
      const isCurrent = beginScopedRequest();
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
      if (!isCurrent()) return;
      const leadData = unwrapApiData<ApiLead>(newApiLead);
      const newLead = mapApiLeadToLead(leadData);
      // Use upsertLeadFromApi (dedup-by-id) instead of an unconditional prepend.
      // When the roleta auto-assigns the lead, the lead_assigned WS event can
      // upsert it into state during the `await leadService.create()` above, so a
      // raw [newLead, ...prev] would insert a second copy — the board would then
      // render two cards for the same id (conflicting framer-motion layoutId).
      // upsertLeadFromApi also preserves the broker the roleta just assigned.
      upsertLeadFromApi(leadData);
      toast.success(`Lead "${newLead.name}" criado com sucesso!`);
    },
    [beginScopedRequest, upsertLeadFromApi],
  );

  const updateLead = useCallback(
    async (id: string, updates: Partial<Lead>, apiDto?: UpdateLeadDTO) => {
      const isCurrent = beginScopedRequest();
      const generation = beginLeadMutation(id);
      const previousLead = leads.find((lead) => lead.id === id);
      setLeads((prev) => prev.map((lead) => (lead.id === id ? { ...lead, ...updates } : lead)));
      try {
        let response: unknown;
        if (apiDto) {
          const normalized = apiDto.phone ? { ...apiDto, phone: parsePhoneBR(apiDto.phone) } : apiDto;
          response = await leadService.update(id, normalized);
        } else {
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

          response = await leadService.update(id, dto);
        }

        if (!isCurrent() || !isLatestLeadMutation(id, generation)) return;
        const updatedLead = unwrapApiData<ApiLead>(response);
        if (!updatedLead?.id) throw new Error("A API não retornou o lead atualizado.");
        upsertLeadFromApi(updatedLead);
      } catch (err) {
        if (!isCurrent()) return;
        if (isLatestLeadMutation(id, generation)) {
          setLeads((prev) =>
            prev.map((lead) => {
              if (lead.id !== id || !previousLead) return lead;
              const stillShowsOptimisticUpdate = Object.entries(updates).every(
                ([key, value]) => lead[key as keyof Lead] === value,
              );
              return stillShowsOptimisticUpdate ? previousLead : lead;
            }),
          );
          notifyApiError(err, { context: "Atualizar lead" });
        }
        throw err;
      }
    },
    [beginLeadMutation, beginScopedRequest, isLatestLeadMutation, leads, upsertLeadFromApi],
  );

  const updateLeadStatus = useCallback(
    async (id: string, status: LeadStatus) => {
      const currentLead = leadsRef.current.find((lead) => lead.id === id);
      if (!currentLead || currentLead.status === status) return;

      const isCurrent = beginScopedRequest();
      const generation = beginLeadMutation(id);
      const previousLead = currentLead;

      // Track this lead as moving — used by fetchLeads to preserve optimistic state
      movingLeadIdsRef.current.add(id);
      setMovingLeadIds((prev) => new Set(prev).add(id));

      setLeads((prev) => prev.map((lead) => (lead.id === id ? { ...lead, status } : lead)));
      const previousMutation = leadStatusMutationQueueRef.current.get(id) ?? Promise.resolve();
      const mutation = previousMutation.catch(() => undefined).then(async () => {
        const response = await leadService.updateStatus(id, (leadStatusToApiLeadStatus[status] || "NEW") as any);
        if (!isCurrent() || !isLatestLeadMutation(id, generation)) return;
        const updatedLead = unwrapApiData<ApiLead>(response);
        if (!updatedLead?.id) throw new Error("A API não retornou o lead atualizado.");
        upsertLeadFromApi(updatedLead);
      });
      leadStatusMutationQueueRef.current.set(id, mutation);

      try {
        await mutation;
        if (!isLatestLeadMutation(id, generation)) return;
        // Success — remove from React state immediately (hides loading indicator)
        setMovingLeadIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        // Delay clearing the ref so the debounced fetchLeads (~80ms) can still
        // see the moving ID and preserve the optimistic state, avoiding a snap-back.
        setTimeout(() => {
          movingLeadIdsRef.current.delete(id);
        }, 300);
      } catch (err) {
        if (!isCurrent()) return;
        if (isLatestLeadMutation(id, generation)) {
          setLeads((prev) =>
            prev.map((lead) =>
              lead.id === id && lead.status === status && previousLead ? previousLead : lead,
            ),
          );
          notifyApiError(err, { context: "Atualizar status do lead" });
        }
        setMovingLeadIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setTimeout(() => {
          movingLeadIdsRef.current.delete(id);
        }, 300);
        throw err;
      } finally {
        if (leadStatusMutationQueueRef.current.get(id) === mutation) {
          leadStatusMutationQueueRef.current.delete(id);
        }
      }
    },
    [beginLeadMutation, beginScopedRequest, isLatestLeadMutation, upsertLeadFromApi],
  );

  const inviteClient = useCallback(
    async (id: string) => {
      const isCurrent = beginScopedRequest();
      await leadService.inviteClient(id);
      if (isCurrent()) toast.success("Convite enviado com sucesso para o portal do cliente!");
    },
    [beginScopedRequest],
  );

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
      isRouletteMutationPending,
      setIsRouletteEnabled,
      activeRouletteAgents,
      setActiveRouletteAgents,
      movingLeadIds,
    }),
    [
      activeRouletteAgents,
      addLead,
      fetchLeads,
      inviteClient,
      isRouletteEnabled,
      isRouletteMutationPending,
      leads,
      movingLeadIds,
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
