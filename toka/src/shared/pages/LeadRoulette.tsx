import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router";
import { downloadCsv } from "../utils/csvExport";
import { escapeCsvCell } from "../utils/sanitizeHtmlUrl";
import { brokerService } from "../services/broker.service";
import { leadService, type QualField, type QualRoutingConfig, type RouletteConfig } from "../services/lead.service";
import { Button } from "../ui/button";
import { PageHeader } from "../ui/page-header";
import {
  Users,
  RefreshCw,
  Settings,
  History,
  Shield,
  Search,
  Play,
  Pause,
  Activity,
  ListPlus,
  Wrench,
  AlertTriangle,
} from "lucide-react";
import { clsx } from "clsx";
import { AnimatePresence } from "motion/react";
import { DEFAULT_QUAL_FIELDS, extractCapabilityOptions, QualificationFormBuilder } from "../components/QualificationFormBuilder";
import { BrokerCapabilitiesPanel } from "../components/BrokerCapabilitiesPanel";
import { useLeadsContext } from "../context/LeadsContext";
import { useAgentsContext } from "../context/AgentsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { useFocusMode } from "../context/FocusModeContext";
import { useWsSubscription } from "../ws/useWsSubscription";
import { useWsConnectionState } from "../ws/useWsConnectionState";
import { RouletteUnassignedAlertDialog } from "../components/RouletteUnassignedAlertDialog";
import { useRouletteAudit, useRouletteConfig, useRouletteConfigWatcher } from "../hooks/useRouletteConfig";
import { useCan } from "../../lib/permissions/usePermission";
import { resolvePropertyDisplay } from "../data";
import { formatISODateBR } from "../utils/format";
import { LiveMonitorTab } from "./LeadRoulette/components/LiveMonitorTab";
import { BrokersQueueTab } from "./LeadRoulette/components/BrokersQueueTab";
import { AddBrokerToRouletteDialog } from "./LeadRoulette/components/AddBrokerToRouletteDialog";
import { ConfigTab } from "./LeadRoulette/components/ConfigTab";
import { HistoryTab } from "./LeadRoulette/components/HistoryTab";
import { SimulationTab } from "./LeadRoulette/components/SimulationTab";

type RouletteHistory = { id: string; lead: string; intent: string; broker: string; status: string; time: string; sla: string };

type TabState = "geral" | "config" | "ferramentas" | "historico" | "qualificacao" | "aovivo";

type BrokerRow = {
  id: string;
  name: string;
  avatar: string;
  status: "online" | "paused";
  slaPaused: boolean;
  load: number;
  maxLoad: number;
  specialty: string[];
  region: string;
  lastAssigned: string;
  lastAssignedAt: number | null;
  role: string;
};

export function LeadRoulette() {
  const navigate = useNavigate();
  const {
    isRouletteEnabled,
    isRouletteMutationPending,
    setIsRouletteEnabled,
    activeRouletteAgents,
    setActiveRouletteAgents,
    togglingAgents,
    leads,
  } = useLeadsContext();
  const { agents, refreshBrokers, syncBrokers } = useAgentsContext();
  const { properties } = usePropertiesContext();
  const { focusMode } = useFocusMode();
  const [activeTab, setActiveTab] = useState<TabState>("aovivo");
  const [configTab, setConfigTab] = useState<"regras" | "pools">("regras");
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [syncingBrokers, setSyncingBrokers] = useState(false);
  const [brokersQuery, setBrokersQuery] = useState("");
  const [brokersStatusFilter, setBrokersStatusFilter] = useState<"all" | "online" | "paused" | "slaPaused">("all");
  const [brokersRoleFilter, setBrokersRoleFilter] = useState<string>("all");
  const [brokersSort, setBrokersSort] = useState<"queue" | "name" | "load" | "last">("queue");
  const [liveViewMode, setLiveViewMode] = useState<"cards" | "list">("cards");
  const [historyData, setHistoryData] = useState<RouletteHistory[]>([]);
  const [unassignedDialogOpen, setUnassignedDialogOpen] = useState(false);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [unassignedDialogLoading, setUnassignedDialogLoading] = useState(false);
  const [rouletteLastIndex, setRouletteLastIndex] = useState<number>(-1);
  const [stageBrokerPoolsMap, setStageBrokerPoolsMap] = useState<Record<string, string[]>>({});
  const [queueStage, setQueueStage] = useState<string>("NEW");
  const [stageLastIndexMap, setStageLastIndexMap] = useState<Record<string, number>>({});
  const [rouletteQualFields, setRouletteQualFields] = useState<QualField[]>([]);
  const [rouletteQualRouting, setRouletteQualRouting] = useState<QualRoutingConfig | null>(null);
  const queueStageLockedRef = useRef(false);

  const handleToggleRoulette = useCallback(
    async () => {
      if (isRouletteMutationPending) return;

      try {
        if (isRouletteEnabled) {
          await setIsRouletteEnabled(false);
          return;
        }

        const status = await leadService.getRouletteUnassignedStatus();
        const hasUnassigned = !!status?.has_unassigned;
        const count = Number(status?.count || 0);
        if (hasUnassigned && count > 0) {
          setUnassignedCount(count);
          setUnassignedDialogOpen(true);
          return;
        }
        await setIsRouletteEnabled(true);
      } catch {
        // LeadsContext already rolls the optimistic toggle back and reports mutation errors.
      }
    },
    [isRouletteEnabled, isRouletteMutationPending, setIsRouletteEnabled],
  );

  const handleEnableAssignAutomatically = useCallback(
    async () => {
      setUnassignedDialogLoading(true);
      try {
        await setIsRouletteEnabled(true, { assignUnassignedLeads: true });
        setUnassignedDialogOpen(false);
      } catch {
        // Keep the decision dialog open so the user can retry.
      } finally {
        setUnassignedDialogLoading(false);
      }
    },
    [setIsRouletteEnabled],
  );

  const handleEnableKeepManual = useCallback(
    async () => {
      setUnassignedDialogLoading(true);
      try {
        await setIsRouletteEnabled(true, { assignUnassignedLeads: false });
        setUnassignedDialogOpen(false);
      } catch {
        // Keep the decision dialog open so the user can retry.
      } finally {
        setUnassignedDialogLoading(false);
      }
    },
    [setIsRouletteEnabled],
  );

  const handleUnassignedDialogCancel = useCallback(() => {
    if (unassignedDialogLoading) return;
    setUnassignedDialogOpen(false);
  }, [unassignedDialogLoading]);

  const [stagePoolsError, setStagePoolsError] = useState<string>("");
  const [stagePools, setStagePools] = useState<Array<{ stage: string; brokerIds: string[] }>>([]);
  const [newStage, setNewStage] = useState<string>("NEW");
  const [openStage, setOpenStage] = useState<string | null>(null);
  const [brokerSearch, setBrokerSearch] = useState<string>("");

  const [simCount, setSimCount] = useState<number>(10);
  const [simStage, setSimStage] = useState<string>("NEW");
  const [simPersist, setSimPersist] = useState<boolean>(false);
  const [simSeed, setSimSeed] = useState<number>(0);
  const [simResult, setSimResult] = useState<any | null>(null);

  useRouletteConfigWatcher();

  const rouletteConfigQuery = useRouletteConfig();
  const configWarnings = rouletteConfigQuery.data?.warnings ?? [];

  const can = useCan();
  const canViewAudit = can("system:view_audit_trail");
  const canConfigureRoulette = can("leads:configure_roulette");
  const canViewRoulette = can("leads:view_roulette") || canConfigureRoulette;
  const canWriteBrokers = can("brokers:write");

  useEffect(() => {
    const allowed: Record<TabState, boolean> = {
      aovivo: canViewRoulette,
      geral: canViewRoulette,
      config: canConfigureRoulette,
      qualificacao: canConfigureRoulette,
      historico: canViewAudit,
      ferramentas: canConfigureRoulette,
    };
    if (allowed[activeTab]) return;
    const fallback: TabState | null = canViewRoulette ? "aovivo" : canViewAudit ? "historico" : canConfigureRoulette ? "config" : null;
    if (fallback && fallback !== activeTab) {
      setActiveTab(fallback);
    }
  }, [activeTab, canViewRoulette, canConfigureRoulette, canViewAudit]);

  const [auditAction, setAuditAction] = useState<string>("");
  const [auditTargetID, setAuditTargetID] = useState<string>("");
  const [auditFrom, setAuditFrom] = useState<string>("");
  const [auditTo, setAuditTo] = useState<string>("");
  const [auditOffset, setAuditOffset] = useState<number>(0);
  const [auditExpanded, setAuditExpanded] = useState<Record<string, boolean>>({});
  const auditLimit = 20;
  const auditQuery = useRouletteAudit(
    {
      limit: auditLimit,
      offset: auditOffset,
      action: auditAction || undefined,
      target_id: auditTargetID.trim() || undefined,
      from: auditFrom || undefined,
      to: auditTo || undefined,
    },
    { enabled: canViewAudit && activeTab === "historico" },
  );

  useEffect(() => {
    setAuditOffset(0);
  }, [auditAction, auditTargetID, auditFrom, auditTo]);

  const auditDownloadCSV = useCallback(() => {
    const items = auditQuery.data?.items ?? [];
    if (items.length === 0) return;
    const header = ["created_at", "action", "actor_id", "actor_email", "target_id", "diff"];
    const rows = items.map((e) =>
      [new Date(e.created_at).toISOString(), e.action, e.actor_id, e.actor_email ?? "", e.target_id ?? "", e.diff == null ? "" : JSON.stringify(e.diff)]
        .map((v) => escapeCsvCell(v))
        .join(","),
    );
    const csv = [header.join(","), ...rows].join("\n");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    downloadCsv(`roleta-audit-${stamp}.csv`, csv);
  }, [auditQuery.data]);

  const auditToggleExpand = useCallback((id: string) => {
    setAuditExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const [brokerDetails, setBrokerDetails] = useState<Record<string, any>>({});
  const [capDialogOpen, setCapDialogOpen] = useState(false);
  const [capBrokerId, setCapBrokerId] = useState<string | null>(null);

  const brokerCapabilityOptions = useMemo(() => {
    return extractCapabilityOptions(
      rouletteQualFields ?? [],
      rouletteQualRouting,
      Object.values(brokerDetails || {}),
    );
  }, [brokerDetails, rouletteQualFields, rouletteQualRouting]);

  const brokers = useMemo<BrokerRow[]>(() => {
    const perAgent: Record<string, { active: number; last: number | null }> = {};
    for (const l of leads) {
      if (!l.agentId) continue;
      const key = l.agentId;
      if (!perAgent[key]) perAgent[key] = { active: 0, last: null };
      if (!["Perdido", "Concluído"].includes(l.status)) {
        perAgent[key].active += 1;
      }
      const createdAt = (l as any)?.created_at;
      if (createdAt) {
        const ms = new Date(createdAt).getTime();
        if (!Number.isNaN(ms)) {
          const prev = perAgent[key].last;
          if (prev === null || ms > prev) perAgent[key].last = ms;
        }
      }
    }

    return agents.map((b) => {
      const details = brokerDetails[b.id];
      const stats = perAgent[b.id] || { active: 0, last: null };
      const lastAssignedStr = stats.last ? formatISODateBR(new Date(stats.last).toISOString()) : "Nunca";
      const specialties =
        Array.isArray(details?.specialties) && details.specialties.length > 0
          ? (details.specialties as any[]).map((s) => String(s || "").trim()).filter(Boolean)
          : [String(b.role || "Geral")];
      const maxLoad = typeof details?.max_active_leads === "number" ? (details.max_active_leads as number) : 0;
      const region =
        Array.isArray(details?.regions) && details.regions.length > 0
          ? (details.regions as any[]).map((r) => String(r || "").trim()).filter(Boolean).join(", ")
          : "Todas";
      return {
        id: b.id,
        name: b.name,
        avatar: b.avatar || "",
        status: activeRouletteAgents.includes(b.id) ? "online" : "paused",
        slaPaused: !!details?.paused,
        load: stats.active,
        maxLoad,
        specialty: specialties,
        region,
        lastAssigned: lastAssignedStr,
        lastAssignedAt: stats.last,
        role: (b.role || "corretor").toLowerCase(),
      };
    });
  }, [activeRouletteAgents, agents, brokerDetails, leads]);

  const selectedBrokerSummary = useMemo<BrokerRow | null>(() => {
    if (!capBrokerId) return null;
    return brokers.find((x) => x.id === capBrokerId) ?? null;
  }, [brokers, capBrokerId]);

  const brokerRoleOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    brokers.forEach((b) => {
      const role = (b.role || "corretor").toLowerCase();
      counts[role] = (counts[role] || 0) + 1;
    });
    const sorted = Object.keys(counts).sort((a, b) => a.localeCompare(b));
    return sorted.map((role) => ({ role, count: counts[role] }));
  }, [brokers]);

  const roleLabel = (role: string) =>
    role === "corretor"
      ? "Corretor"
      : role === "financeiro"
        ? "Financeiro"
        : role === "admin"
          ? "Admin"
          : role === "operacoes"
            ? "Operações"
            : role === "gestor"
              ? "Gestor"
              : role;

  const filteredBrokers = useMemo(() => {
    const q = brokersQuery.trim().toLowerCase();
    let list = brokers.slice();

    if (brokersStatusFilter === "online") {
      list = list.filter((b) => b.status === "online" && !b.slaPaused);
    } else if (brokersStatusFilter === "paused") {
      list = list.filter((b) => b.status === "paused" && !b.slaPaused);
    } else if (brokersStatusFilter === "slaPaused") {
      list = list.filter((b) => b.slaPaused);
    }

    if (brokersRoleFilter !== "all") {
      list = list.filter((b) => (b.role || "corretor").toLowerCase() === brokersRoleFilter);
    }

    if (q) {
      list = list.filter((b) => {
        const hay = [b.name, b.id, b.region, ...(Array.isArray(b.specialty) ? b.specialty : [])]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }

    const withQueueSort = (a: any, b: any) => {
      const aSla = a.slaPaused ? 1 : 0;
      const bSla = b.slaPaused ? 1 : 0;
      if (aSla !== bSla) return aSla - bSla;
      const aOnline = a.status === "online" ? 0 : 1;
      const bOnline = b.status === "online" ? 0 : 1;
      if (aOnline !== bOnline) return aOnline - bOnline;
      const aLoad = typeof a.load === "number" ? a.load : 0;
      const bLoad = typeof b.load === "number" ? b.load : 0;
      if (aLoad !== bLoad) return bLoad - aLoad;
      return String(a.name || "").localeCompare(String(b.name || ""));
    };

    if (brokersSort === "name") {
      list.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    } else if (brokersSort === "load") {
      list.sort((a, b) => (b.load || 0) - (a.load || 0));
    } else if (brokersSort === "last") {
      list.sort((a, b) => (b.lastAssignedAt || 0) - (a.lastAssignedAt || 0));
    } else {
      list.sort(withQueueSort);
    }

    return list;
  }, [brokers, brokersQuery, brokersRoleFilter, brokersSort, brokersStatusFilter]);

  const loadBrokerDetails = useCallback(async () => {
    try {
      const res = await brokerService.getAll();
      const all = res.data?.data ?? [];
      const map: Record<string, any> = {};
      for (const b of all) map[b.id] = b;
      setBrokerDetails(map);
    } catch {
      setBrokerDetails({});
    }
  }, []);

  const handleSyncTeamBrokers = useCallback(async () => {
    setSyncingBrokers(true);
    try {
      await syncBrokers?.();
      await loadBrokerDetails();
    } finally {
      setSyncingBrokers(false);
    }
  }, [loadBrokerDetails, syncBrokers]);

  useEffect(() => {
    let active = true;
    const bootstrapBrokers = async () => {
      await refreshBrokers();
      await syncBrokers?.();
      if (active) {
        await loadBrokerDetails();
      }
    };
    void bootstrapBrokers();
    return () => {
      active = false;
    };
  }, [loadBrokerDetails, refreshBrokers, syncBrokers]);

  const agentIdsKey = useMemo(() => agents.map((a) => a.id).join("|"), [agents]);

  useEffect(() => {
    if (!agentIdsKey) return;
    void loadBrokerDetails();
  }, [agentIdsKey, loadBrokerDetails]);

  useEffect(() => {
    leadService
      .getRouletteConfig()
      .then((cfg: any) => {
        setRouletteLastIndex(typeof cfg?.last_index === "number" ? cfg.last_index : -1);
        if (typeof cfg?.simulationSeed === "number") {
          setSimSeed(cfg.simulationSeed);
        }
        setRouletteQualFields(
          Array.isArray(cfg?.qualFields) && cfg.qualFields.length > 0 ? (cfg.qualFields as QualField[]) : (DEFAULT_QUAL_FIELDS as QualField[]),
        );
        setRouletteQualRouting((cfg?.qualRouting as QualRoutingConfig) ?? null);
        const pools = (cfg as any)?.stage_broker_pools || {};
        const mapped: Record<string, string[]> = {};
        Object.entries(pools).forEach(([stage, brokerIds]) => {
          const key = String(stage || "").toUpperCase();
          const ids = Array.isArray(brokerIds) ? (brokerIds as any[]).filter(Boolean).map(String) : [];
          if (key && ids.length > 0) mapped[key] = ids;
        });
        setStageBrokerPoolsMap(mapped);

        const stageIdx = (cfg as any)?.stage_last_index || {};
        const stageMapped: Record<string, number> = {};
        Object.entries(stageIdx).forEach(([stage, idx]) => {
          const key = String(stage || "").toUpperCase();
          if (!key) return;
          if (typeof idx === "number") stageMapped[key] = idx;
        });
        setStageLastIndexMap(stageMapped);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (queueStageLockedRef.current) return;

    const stageKeys = new Set<string>();
    Object.keys(stageBrokerPoolsMap || {}).forEach((k) => stageKeys.add(String(k).toUpperCase()));
    Object.keys(stageLastIndexMap || {}).forEach((k) => stageKeys.add(String(k).toUpperCase()));

    if (stageKeys.size === 0) return;

    const preferred = ["NEW", "PENDING_ACCEPTANCE", "CONTACTED", "QUALIFIED", "VISIT_SCHEDULED", "PROPOSAL", "NEGOTIATION", "CONVERTED", "LOST"];

    const hasUsefulPool = (stage: string) => {
      const pool = stageBrokerPoolsMap[stage];
      if (!Array.isArray(pool) || pool.length === 0) return false;
      const active = new Set(activeRouletteAgents || []);
      return pool.some((id) => active.has(id));
    };

    let candidate = preferred.find((s) => stageKeys.has(s) && (hasUsefulPool(s) || stageLastIndexMap[s] !== undefined));
    if (!candidate) {
      let bestStage = "";
      let bestScore = -1;
      const active = new Set(activeRouletteAgents || []);
      for (const s of stageKeys) {
        const pool = stageBrokerPoolsMap[s];
        if (!Array.isArray(pool) || pool.length === 0) continue;
        const score = pool.reduce((acc, id) => acc + (active.has(id) ? 1 : 0), 0);
        if (score > bestScore) {
          bestScore = score;
          bestStage = s;
        }
      }
      candidate = bestStage || Array.from(stageKeys)[0];
    }

    const next = String(candidate || "NEW").toUpperCase();
    if (next && next !== String(queueStage || "").toUpperCase()) {
      setQueueStage(next);
    }
  }, [activeRouletteAgents, queueStage, stageBrokerPoolsMap, stageLastIndexMap]);

  useEffect(() => {
    if (activeTab !== "config" || configTab !== "pools") return;
    leadService
      .getRouletteConfig()
      .then((cfg: any) => {
        setRouletteLastIndex(typeof cfg?.last_index === "number" ? cfg.last_index : -1);
        const pools = (cfg as any)?.stage_broker_pools || {};
        const mapped: Record<string, string[]> = {};
        Object.entries(pools).forEach(([stage, brokerIds]) => {
          const key = String(stage || "").toUpperCase();
          const ids = Array.isArray(brokerIds) ? (brokerIds as any[]).filter(Boolean).map(String) : [];
          if (key && ids.length > 0) mapped[key] = ids;
        });
        setStageBrokerPoolsMap(mapped);
        const stageIdx = (cfg as any)?.stage_last_index || {};
        const stageMapped: Record<string, number> = {};
        Object.entries(stageIdx).forEach(([stage, idx]) => {
          const key = String(stage || "").toUpperCase();
          if (!key) return;
          if (typeof idx === "number") stageMapped[key] = idx;
        });
        setStageLastIndexMap(stageMapped);
        const rows = Object.entries(pools).map(([stage, brokerIds]) => ({
          stage: String(stage || "").toUpperCase(),
          brokerIds: Array.isArray(brokerIds) ? (brokerIds as any[]).filter(Boolean).map(String) : [],
        }));
        rows.sort((a, b) => a.stage.localeCompare(b.stage));
        setStagePools(rows);
        setStagePoolsError("");
      })
      .catch(() => {
        setStagePools([]);
        setStagePoolsError("");
      });
  }, [activeTab, configTab]);

  const eligibleBrokers = brokers.filter((b) => activeRouletteAgents.includes(b.id));
  const eligibleBrokersFiltered = eligibleBrokers.filter((b) => (b.name || "").toLowerCase().includes(brokerSearch.toLowerCase()));

  const removeStageRow = (stage: string) => {
    setStagePools((prev) => prev.filter((r) => r.stage !== stage));
    setOpenStage((prev) => (prev === stage ? null : prev));
  };

  const toggleBrokerInStage = (stage: string, brokerId: string) => {
    setStagePools((prev) =>
      prev.map((r) => {
        if (r.stage !== stage) return r;
        const has = r.brokerIds.includes(brokerId);
        return { ...r, brokerIds: has ? r.brokerIds.filter((id) => id !== brokerId) : [...r.brokerIds, brokerId] };
      }),
    );
  };

  const [liveFeed, setLiveFeed] = useState<any[]>([]);
  const leadCounterRef = useRef(0);

  const isWsConnected = useWsConnectionState();

  useEffect(() => {
    if (activeTab !== "aovivo") return;
    leadService
      .getRouletteHistory({ limit: 20, offset: 0 })
      .then((res: any) => {
        const items = (res as any)?.items || (res as any)?.data?.items || [];
        const mapped = (items || [])
          .slice(0, 20)
          .map((h: any) => {
            const leadId = String(h.lead_id || "");
            const brokerId = String(h.to_broker_id || "");
            const leadObj = leads.find((l) => l.id === leadId);
            const brokerObj = agents.find((a) => a.id === brokerId);
            return {
              id: leadObj?.displayId || leadId.slice(0, 8) || "—",
              uniqueKey: `history-${String(h.id || `${leadId}-${brokerId}`)}`,
              name: leadObj?.name || `Lead ${leadId.slice(0, 6)}`,
              intent: leadObj?.property ? resolvePropertyDisplay(leadObj.property, properties) : h.stage || "—",
              broker: brokerObj?.name || brokerId.slice(0, 6),
              status: String(h.stage || ""),
              time: h.created_at ? new Date(h.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "",
            };
          });
        setLiveFeed(mapped);
      })
      .catch(() => {});
  }, [activeTab, leads, agents, properties]);

  const handleLeadAssigned = useCallback(
    (event: any) => {
      const leadId = event.payload?.lead_id as string | undefined;
      const brokerId = event.payload?.broker_id as string | undefined;
      const stage = (event.payload?.stage ?? event.payload?.status) as string | undefined;
      if (!leadId || !brokerId) return;

      const leadObj = leads.find((l) => l.id === leadId);
      const brokerObj = agents.find((a) => a.id === brokerId);

      leadCounterRef.current += 1;
      const uniqueKey = `lead-assigned-${Date.now()}-${leadCounterRef.current}`;
      setLiveFeed((curr) => [
        {
          id: leadObj?.displayId || leadId.slice(0, 8),
          uniqueKey,
          name: leadObj?.name || `Lead ${leadId.slice(0, 6)}`,
          intent: leadObj?.property ? resolvePropertyDisplay(leadObj.property, properties) : stage || "—",
          broker: brokerObj?.name || brokerId.slice(0, 6),
          status: stage || "",
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        },
        ...curr,
      ].slice(0, 100));

      const stageKey = String(stage || "NEW").toUpperCase();
      queueStageLockedRef.current = true;
      setQueueStage(stageKey);
      const pool = (stageBrokerPoolsMap[stageKey]?.length ? stageBrokerPoolsMap[stageKey] : activeRouletteAgents) || [];
      const idx = pool.indexOf(brokerId);
      if (idx >= 0) {
        setStageLastIndexMap((prev) => ({ ...prev, [stageKey]: idx }));
        if (!stageBrokerPoolsMap[stageKey]?.length) {
          setRouletteLastIndex(idx);
        }
      }
    },
    [activeRouletteAgents, agents, leads, stageBrokerPoolsMap, properties],
  );

  useWsSubscription("lead_assigned", handleLeadAssigned);

  useEffect(() => {
    if (activeTab !== "historico") return;
    leadService
      .getRouletteHistory({ limit: 50, offset: 0 })
      .then((res: any) => {
        const items = (res as any)?.items || (res as any)?.data?.items || [];
        const mapped: RouletteHistory[] = (items || []).map((h: any) => {
          const leadObj = leads.find((l) => l.id === h.lead_id);
          const brokerObj = agents.find((a) => a.id === h.to_broker_id) ?? agents.find((a) => a.id === h.from_broker_id);
          const reason = String(h.reason || "").toLowerCase();
          let status = "pendente";
          let sla = "—";
          if (reason.startsWith("sla:")) {
            status = "redirecionado";
            sla = "Expirado";
          } else if (reason === "rejected") {
            status = "recusado";
            sla = "Recusado";
          } else if (reason === "pending_acceptance") {
            status = "aguardando";
            sla = "Pendente";
          } else if (reason === "assigned") {
            status = "aceito";
            sla = "Direto";
          } else if (reason === "accepted") {
            status = "aceito";
            sla = "OK";
          }
          return {
            id: h.id,
            lead: leadObj?.name || `Lead ${String(h.lead_id || "").slice(0, 6)}`,
            intent: leadObj?.property ? resolvePropertyDisplay(leadObj.property, properties) : h.stage || "—",
            broker: brokerObj?.name || String(h.to_broker_id || h.from_broker_id || "").slice(0, 6),
            status,
            time: h.created_at ? new Date(h.created_at).toLocaleString() : "",
            sla,
          };
        });
        setHistoryData(mapped);
      })
      .catch(() => setHistoryData([]));
  }, [activeTab, leads, agents, properties]);

  const toggleBrokerStatus = (brokerId: string, currentStatus: string) => {
    setActiveRouletteAgents((prev) => {
      let newAgents;
      if (currentStatus === "paused") {
        newAgents = prev.includes(brokerId) ? prev : [...prev, brokerId];
      } else {
        newAgents = prev.filter((id) => id !== brokerId);
      }

      return newAgents;
    });
  };

  const handleAddBrokersToRoulette = useCallback(
    (brokerIds: string[]) => {
      if (brokerIds.length === 0) return;
      setActiveRouletteAgents((prev) => {
        const next = [...prev];
        for (const id of brokerIds) {
          if (!next.includes(id)) next.push(id);
        }
        return next;
      });
    },
    [setActiveRouletteAgents],
  );

  const onlineBrokersCount = brokers.filter((b) => b.status === "online").length;
  const activeBrokersCount = brokers.length;

  const leadsHoje = leads.filter((l) => {
    if (!(l as any).created_at) return false;
    const date = new Date((l as any).created_at);
    const today = new Date();
    return date.getDate() === today.getDate() && date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
  }).length;

  const getStatusColor = (status: string) => {
    switch (status) {
      case "online":
        return "bg-status-ok";
      case "paused":
        return "bg-status-warning";
      case "offline":
        return "bg-muted-foreground/30";
      default:
        return "bg-muted-foreground/30";
    }
  };

  const getHistoryStatusStyle = (status: string) => {
    switch (status) {
      case "aceito":
        return "bg-status-ok-soft text-status-ok border-status-ok/30";
      case "aguardando":
        return "bg-status-warning-soft text-status-warning border-status-warning/30";
      case "redirecionado":
      case "recusado":
        return "bg-status-critical-soft text-status-critical border-status-critical/30";
      default:
        return "bg-muted text-foreground border-border";
    }
  };

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const historyHoje = historyData.filter((h) => {
    const d = new Date(h.time.replace(/(\d{2})\/(\d{2})\/(\d{4})/, "$2/$1/$3"));
    return d >= todayStart || h.time.includes(new Intl.DateTimeFormat('pt-BR').format(todayStart));
  });

  const redirecionadosHojeCount = historyHoje.filter((h) => h.status === "redirecionado").length;
  const leadsHojeReal = historyHoje.length > 0 ? historyHoje.length : leadsHoje;
  const pctRedirecionados = leadsHojeReal > 0 ? Math.round((redirecionadosHojeCount / leadsHojeReal) * 100) : 0;
  // Sem timestamp individual de aceite separado no contrato da roleta, não fabricamos média fictícia.
  const slaMedioHoje = useMemo(() => {
    const measuredDurations = historyHoje
      .map((item) => {
        const match = /^(\d+)s$/.exec(item.sla.trim());
        return match ? Number(match[1]) : null;
      })
      .filter((seconds): seconds is number => seconds !== null && Number.isFinite(seconds));
    if (measuredDurations.length === 0) return leadsHojeReal > 0 ? "N/D" : "0s";
    const avgSec = Math.round(measuredDurations.reduce((a, b) => a + b, 0) / measuredDurations.length);
    if (avgSec < 60) return `${avgSec}s`;
    return `${Math.floor(avgSec / 60)}m ${avgSec % 60}s`;
  }, [historyHoje, leadsHojeReal]);

  const handleSavePools = async () => {
    try {
      setStagePoolsError("");
      const obj: Record<string, string[]> = {};
      stagePools.forEach((r) => {
        const key = r.stage.trim().toUpperCase();
        const ids = (r.brokerIds || []).filter(Boolean);
        if (key && ids.length > 0) obj[key] = ids;
      });
      await leadService.updateRouletteConfig({ stage_broker_pools: obj });
      setStageBrokerPoolsMap(obj);
    } catch {
      setStagePoolsError("Não foi possível salvar os pools. Verifique sua conexão e tente novamente.");
    }
  };

  const handleReloadPools = async () => {
    try {
      const cfg = await leadService.getRouletteConfig();
      setRouletteLastIndex(typeof (cfg as any)?.last_index === "number" ? (cfg as any).last_index : -1);
      const pools = (cfg as any)?.stage_broker_pools || {};
      const mappedObj: Record<string, string[]> = {};
      Object.entries(pools).forEach(([stage, brokerIds]) => {
        const key = String(stage || "").toUpperCase();
        const ids = Array.isArray(brokerIds) ? (brokerIds as any[]).filter(Boolean).map(String) : [];
        if (key && ids.length > 0) mappedObj[key] = ids;
      });
      setStageBrokerPoolsMap(mappedObj);
      const stageIdx = (cfg as any)?.stage_last_index || {};
      const stageMapped: Record<string, number> = {};
      Object.entries(stageIdx).forEach(([stage, idx]) => {
        const key = String(stage || "").toUpperCase();
        if (!key) return;
        if (typeof idx === "number") stageMapped[key] = idx;
      });
      setStageLastIndexMap(stageMapped);
      const rows = Object.entries(pools).map(([stage, brokerIds]) => ({
        stage: String(stage || "").toUpperCase(),
        brokerIds: Array.isArray(brokerIds) ? (brokerIds as any[]).filter(Boolean).map(String) : [],
      }));
      rows.sort((a, b) => a.stage.localeCompare(b.stage));
      setStagePools(rows);
      setStagePoolsError("");
    } catch {
      // silent
    }
  };

  const handleRunSimulation = async () => {
    try {
      const r = await leadService.simulateRoulette({
        count: simCount,
        stage: simStage,
        persist: simPersist,
        seed: simSeed > 0 ? simSeed : undefined,
      });
      setSimResult(r);
    } catch {
      setSimResult(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-muted/50 font-sans relative overflow-hidden">
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
        <PageHeader
          title={
            <span className="flex items-center gap-3">
              Roleta de Leads
              <span
                className={clsx(
                  "px-2.5 py-1 text-xs font-bold rounded-full border flex items-center gap-1.5",
                  isRouletteEnabled ? "bg-status-ok-soft text-status-ok border-status-ok/30" : "bg-muted text-muted-foreground border-border",
                )}
              >
                <span className={clsx("w-2 h-2 rounded-full", isRouletteEnabled ? "bg-status-ok" : "bg-muted-foreground/30")}></span>
                {isRouletteEnabled ? "Roleta Ativa" : "Roleta Pausada"}
              </span>
            </span>
          }
          description="Distribuição automática, qualificação inteligente e balanceamento de carga entre corretores"
        >
          <Button
            variant={isRouletteEnabled ? "outline" : "default"}
            onClick={handleToggleRoulette}
            loading={isRouletteMutationPending}
            loadingText="Salvando..."
          >
            {isRouletteEnabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {isRouletteEnabled ? "Pausar Distribuição" : "Ativar Distribuição"}
          </Button>
          <RouletteUnassignedAlertDialog
            open={unassignedDialogOpen}
            count={unassignedCount}
            isLoading={unassignedDialogLoading}
            onAssignAutomatically={handleEnableAssignAutomatically}
            onKeepManual={handleEnableKeepManual}
            onCancel={handleUnassignedDialogCancel}
          />
          <BrokerCapabilitiesPanel
            open={capDialogOpen}
            onClose={() => {
              setCapDialogOpen(false);
              setCapBrokerId(null);
            }}
            broker={capBrokerId ? brokerDetails[capBrokerId] ?? null : null}
            brokerSummary={
              selectedBrokerSummary
                ? {
                    status: selectedBrokerSummary.status,
                    slaPaused: selectedBrokerSummary.slaPaused,
                    load: selectedBrokerSummary.load,
                    maxLoad: selectedBrokerSummary.maxLoad,
                    lastAssigned: selectedBrokerSummary.lastAssigned,
                  }
                : null
            }
            stagePoolsMap={stageBrokerPoolsMap}
            onToggleRouletteStatus={selectedBrokerSummary ? () => toggleBrokerStatus(selectedBrokerSummary.id, selectedBrokerSummary.status) : undefined}
            toggling={selectedBrokerSummary ? togglingAgents.has(selectedBrokerSummary.id) : false}
            onOpenPoolsConfig={() => {
              setActiveTab("config");
              setConfigTab("pools");
              setCapDialogOpen(false);
            }}
            specialtyOptions={brokerCapabilityOptions.specialties}
            regionOptions={brokerCapabilityOptions.regions}
            onSaved={() => {
              loadBrokerDetails();
              refreshBrokers();
            }}
          />
          <AddBrokerToRouletteDialog
            open={addDialogOpen}
            onClose={() => setAddDialogOpen(false)}
            brokers={brokers}
            roleLabel={roleLabel}
            canSyncBrokers={canWriteBrokers}
            syncingBrokers={syncingBrokers}
            onSyncBrokers={handleSyncTeamBrokers}
            onAddBrokers={handleAddBrokersToRoulette}
            onConfigureBroker={(id) => {
              setCapBrokerId(id);
              setCapDialogOpen(true);
            }}
            onManageTeam={() => navigate("/configuracoes?section=team")}
          />
        </PageHeader>

        <div role="tablist" aria-label="Seções da roleta" className="flex items-center gap-6 mt-8 border-b border-border overflow-x-auto no-scrollbar">
          {canViewRoulette && (
            <button
              role="tab"
              aria-selected={activeTab === "aovivo"}
              onClick={() => setActiveTab("aovivo")}
              className={clsx(
                "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap",
                activeTab === "aovivo" ? "border-status-critical text-status-critical" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Activity className={clsx("w-4 h-4", isRouletteEnabled && "animate-pulse")} aria-hidden="true" /> Monitor Ao Vivo
            </button>
          )}
          {canViewRoulette && (
            <button
              role="tab"
              aria-selected={activeTab === "geral"}
              onClick={() => setActiveTab("geral")}
              className={clsx(
                "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
                activeTab === "geral" ? "border-primary-600 text-primary-600" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Users className="w-4 h-4" aria-hidden="true" /> Corretores &amp; Fila
            </button>
          )}
          {canConfigureRoulette && (
            <button
              role="tab"
              aria-selected={activeTab === "config"}
              onClick={() => setActiveTab("config")}
              className={clsx(
                "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
                activeTab === "config" ? "border-primary-600 text-primary-600" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Settings className="w-4 h-4" aria-hidden="true" /> Configuração
            </button>
          )}
          {canConfigureRoulette && (
            <button
              role="tab"
              aria-selected={activeTab === "qualificacao"}
              onClick={() => setActiveTab("qualificacao")}
              className={clsx(
                "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
                activeTab === "qualificacao" ? "border-primary-600 text-primary-600" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <ListPlus className="w-4 h-4" aria-hidden="true" /> Qualificação (Forms)
            </button>
          )}
          {canViewAudit && (
            <button
              role="tab"
              aria-selected={activeTab === "historico"}
              onClick={() => setActiveTab("historico")}
              className={clsx(
                "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2",
                activeTab === "historico" ? "border-primary-600 text-primary-600" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <History className="w-4 h-4" aria-hidden="true" /> Histórico de Envios
            </button>
          )}
          {canConfigureRoulette && (
            <button
              role="tab"
              aria-selected={activeTab === "ferramentas"}
              onClick={() => setActiveTab("ferramentas")}
              className={clsx(
                "pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap",
                activeTab === "ferramentas" ? "border-primary-600 text-primary-600" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Wrench className="w-4 h-4" aria-hidden="true" /> Ferramentas
            </button>
          )}
        </div>
      </div>

      {configWarnings.length > 0 && (
        <div role="alert" aria-live="polite" className="mx-6 lg:mx-8 mt-4 rounded-xl border border-status-warning/30 bg-status-warning-soft p-4">
          <h4 className="text-sm font-bold text-status-warning mb-2 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            Atenção na configuração da roleta
          </h4>
          <ul className="space-y-1.5 text-sm text-status-warning/90 list-disc list-inside">
            {configWarnings.map((msg, i) => (
              <li key={i}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      <div className={clsx("flex-1 p-6 lg:p-8", activeTab === "aovivo" ? "flex flex-col overflow-hidden" : "overflow-y-auto")}>
        <AnimatePresence mode="wait">
          {activeTab === "aovivo" && (
            <LiveMonitorTab
              brokers={brokers}
              liveFeed={liveFeed}
              isRouletteEnabled={isRouletteEnabled}
              isWsConnected={isWsConnected}
              liveViewMode={liveViewMode}
              setLiveViewMode={setLiveViewMode}
              queueStage={queueStage}
              stageBrokerPoolsMap={stageBrokerPoolsMap}
              activeRouletteAgents={activeRouletteAgents}
              stageLastIndexMap={stageLastIndexMap}
              rouletteLastIndex={rouletteLastIndex}
            />
          )}

          {activeTab === "geral" && (
            <BrokersQueueTab
              filteredBrokers={filteredBrokers}
              brokers={brokers}
              brokersQuery={brokersQuery}
              setBrokersQuery={setBrokersQuery}
              brokersStatusFilter={brokersStatusFilter}
              setBrokersStatusFilter={setBrokersStatusFilter}
              brokersRoleFilter={brokersRoleFilter}
              setBrokersRoleFilter={setBrokersRoleFilter}
              brokersSort={brokersSort}
              setBrokersSort={setBrokersSort}
              brokerRoleOptions={brokerRoleOptions}
              roleLabel={roleLabel}
              getStatusColor={getStatusColor}
              focusMode={focusMode}
              togglingAgents={togglingAgents}
              onlineBrokersCount={onlineBrokersCount}
              activeBrokersCount={activeBrokersCount}
              leadsHojeReal={leadsHojeReal}
              slaMedioHoje={slaMedioHoje}
              redirecionadosHojeCount={redirecionadosHojeCount}
              pctRedirecionados={pctRedirecionados}
              onToggleBrokerStatus={toggleBrokerStatus}
              onOpenCapabilities={(id) => {
                setCapBrokerId(id);
                setCapDialogOpen(true);
              }}
              onAddBrokerToRoulette={() => {
                setAddDialogOpen(true);
              }}
            />
          )}

          {activeTab === "config" && (
            <ConfigTab
              configTab={configTab}
              setConfigTab={setConfigTab}
              stagePools={stagePools}
              setStagePools={setStagePools}
              newStage={newStage}
              setNewStage={setNewStage}
              openStage={openStage}
              setOpenStage={setOpenStage}
              brokerSearch={brokerSearch}
              setBrokerSearch={setBrokerSearch}
              stagePoolsError={stagePoolsError}
              setStagePoolsError={setStagePoolsError}
              eligibleBrokers={eligibleBrokers}
              eligibleBrokersFiltered={eligibleBrokersFiltered}
              setStageBrokerPoolsMap={setStageBrokerPoolsMap}
              setRouletteLastIndex={setRouletteLastIndex}
              setStageLastIndexMap={setStageLastIndexMap}
              onSavePools={handleSavePools}
              onReloadPools={handleReloadPools}
              onRemoveStageRow={removeStageRow}
              onToggleBrokerInStage={toggleBrokerInStage}
            />
          )}

          {activeTab === "qualificacao" && (
            <div className="max-w-5xl">
              <QualificationFormBuilder
                onSaved={(cfg: RouletteConfig) => {
                  setRouletteQualFields(Array.isArray(cfg?.qualFields) && cfg.qualFields.length > 0 ? (cfg.qualFields as QualField[]) : (DEFAULT_QUAL_FIELDS as QualField[]));
                  setRouletteQualRouting((cfg?.qualRouting as QualRoutingConfig) ?? null);
                }}
              />
            </div>
          )}

          {activeTab === "ferramentas" && (
            <SimulationTab
              simCount={simCount}
              setSimCount={setSimCount}
              simStage={simStage}
              setSimStage={setSimStage}
              simPersist={simPersist}
              setSimPersist={setSimPersist}
              simSeed={simSeed}
              setSimSeed={setSimSeed}
              simResult={simResult}
              eligibleBrokers={eligibleBrokers}
              onRunSimulation={handleRunSimulation}
            />
          )}

          {activeTab === "historico" && (
            <HistoryTab
              historyData={historyData}
              canViewAudit={canViewAudit}
              auditQuery={auditQuery}
              auditAction={auditAction}
              setAuditAction={setAuditAction}
              auditTargetID={auditTargetID}
              setAuditTargetID={setAuditTargetID}
              auditFrom={auditFrom}
              setAuditFrom={setAuditFrom}
              auditTo={auditTo}
              setAuditTo={setAuditTo}
              auditOffset={auditOffset}
              setAuditOffset={setAuditOffset}
              auditLimit={auditLimit}
              auditExpanded={auditExpanded}
              auditToggleExpand={auditToggleExpand}
              auditDownloadCSV={auditDownloadCSV}
              getHistoryStatusStyle={getHistoryStatusStyle}
            />
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
