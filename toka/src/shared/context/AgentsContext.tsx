import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { brokerService, type BrokerDTO } from "../services/broker.service";
import { useWsSubscription } from "../ws/useWsSubscription";
import { getAvatarThumbUrl } from "../media";
import { retry } from "../lib/retry";
import { readAgentsCache, writeAgentsCache } from "../lib/agentsCache";
import type { Agent } from "../types/agent";

type CompanyMemberLike = {
  account_id: string;
  email: string;
  name?: string;
  functional_role?: string;
  profile?: string;
  avatar_url?: string;
};

type AgentsContextValue = {
  agents: Agent[];
  refreshBrokers: () => Promise<void>;
};

const AgentsContext = createContext<AgentsContextValue | null>(null);

export function AgentsProvider({
  children,
  isAuthenticated,
  companyId,
  permissionsLoading,
  canReadBrokers,
  listCompanyMembers,
  getPermissions,
}: {
  children: ReactNode;
  isAuthenticated: boolean;
  companyId?: string;
  permissionsLoading: boolean;
  canReadBrokers: boolean;
  listCompanyMembers?: (companyId: string) => Promise<CompanyMemberLike[]>;
  getPermissions?: () => Promise<unknown>;
}) {
  const [agents, setAgents] = useState<Agent[]>([]);

  const mapBrokersToAgents = useCallback((brokers: BrokerDTO[]): Agent[] => {
    const filtered = brokers.filter((b) => b.active !== false);
    const mapped: Agent[] = filtered.map((b) => ({
      id: b.id,
      name: b.name,
      role: b.role,
      avatar: b.avatar ? getAvatarThumbUrl(b.avatar, 64) : undefined,
    }));
    return mapped.filter(
      (agent, index, self) =>
        index === self.findIndex((t) => t.id === agent.id || (t.name === agent.name && !!t.name)),
    );
  }, []);

  const syncBrokersWithMembers = useCallback(
    async (resolvedCompanyId: string, initialBrokers: BrokerDTO[]) => {
      if (!listCompanyMembers) return;
      try {
        const members = await listCompanyMembers(resolvedCompanyId);

        if (getPermissions) {
          try {
            await getPermissions();
          } catch (e) {
            console.warn("[brokers] permissões não disponíveis para sync de roleta", e);
          }
        }

        let needsRefetch = false;
        for (const m of members) {
          const existingBroker = initialBrokers.find((b) => b.id === m.account_id || b.email === m.email);
          try {
            if (existingBroker) {
              const incomingRole = m.functional_role || m.profile;
              const expectedActive = m.profile !== "removed";
              if (
                existingBroker.role !== incomingRole ||
                existingBroker.name !== (m.name || m.email) ||
                existingBroker.active !== expectedActive ||
                existingBroker.avatar !== m.avatar_url
              ) {
                await brokerService.update(existingBroker.id, {
                  name: m.name || m.email,
                  role: incomingRole,
                  active: expectedActive,
                  avatar: m.avatar_url,
                });
                needsRefetch = true;
              }
            } else if (m.profile !== "removed") {
              await brokerService.create({
                id: m.account_id,
                name: m.name || m.email,
                role: m.functional_role || m.profile || "corretor",
                email: m.email,
                avatar: m.avatar_url,
                active: true,
              });
              needsRefetch = true;
            }
          } catch (memberErr) {
            console.warn(`[brokers] falha ao sincronizar membro ${m.account_id}`, memberErr);
          }
        }

        for (const b of initialBrokers) {
          const stillInCompany = members.find((m) => m.account_id === b.id || m.email === b.email);
          if (!stillInCompany && b.active !== false && b.role !== "removed") {
            try {
              await brokerService.update(b.id, { role: "removed", active: false });
              needsRefetch = true;
            } catch {
            }
          }
        }

        if (needsRefetch) {
          try {
            const newRes = await retry(() => brokerService.getAll(), {
              attempts: 2,
              baseDelayMs: 500,
            });
            const newBrokersData: BrokerDTO[] = newRes.data?.data || [];
            const mapped = mapBrokersToAgents(newBrokersData);
            setAgents(mapped);
            writeAgentsCache(resolvedCompanyId, mapped);
          } catch (e) {
            console.warn("[brokers] refetch pós-sync falhou; mantendo agents anteriores", e);
          }
        }
      } catch (e) {
        console.warn("[brokers] sync com membros da empresa falhou (silencioso)", e);
      }
    },
    [getPermissions, listCompanyMembers, mapBrokersToAgents],
  );

  const refreshBrokers = useCallback(async () => {
    const resolvedCompanyId = companyId || "";

    if (resolvedCompanyId) {
      const cached = readAgentsCache(resolvedCompanyId);
      if (cached && cached.length > 0) {
        setAgents(cached);
      }
    }

    let brokersData: BrokerDTO[] = [];
    try {
      const response = await retry(() => brokerService.getAll(), {
        attempts: 3,
        baseDelayMs: 500,
        onRetry: (attempt, err) => {
          console.warn(`[brokers] tentativa ${attempt} falhou, retentando...`, err);
        },
      });
      brokersData = response.data?.data || [];

      const mappedAgents = mapBrokersToAgents(brokersData);
      setAgents(mappedAgents);
      if (resolvedCompanyId) writeAgentsCache(resolvedCompanyId, mappedAgents);
    } catch (error) {
      console.error("Erro ao buscar corretores após retries:", error);
    }

    if (!resolvedCompanyId) return;
    void syncBrokersWithMembers(resolvedCompanyId, brokersData);
  }, [companyId, mapBrokersToAgents, syncBrokersWithMembers]);

  useEffect(() => {
    if (!isAuthenticated) {
      setAgents([]);
      return;
    }

    if (!companyId || permissionsLoading) return;

    setAgents([]);
    if (canReadBrokers) {
      void refreshBrokers();
    }
  }, [canReadBrokers, companyId, isAuthenticated, permissionsLoading, refreshBrokers]);

  useEffect(() => {
    if (!isAuthenticated || !companyId || permissionsLoading) return;
    if (!canReadBrokers) return;

    let lastRefetchAt = Date.now();
    const MIN_INTERVAL_MS = 30 * 1000;

    const onVisibilityChange = () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRefetchAt < MIN_INTERVAL_MS) return;
      lastRefetchAt = now;
      refreshBrokers().catch(() => {});
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onVisibilityChange);
    };
  }, [canReadBrokers, companyId, isAuthenticated, permissionsLoading, refreshBrokers]);

  const handleBrokerChanged = useCallback(() => {
    if (!isAuthenticated || !companyId || permissionsLoading) return;
    if (!canReadBrokers) return;
    refreshBrokers().catch(() => {});
  }, [canReadBrokers, companyId, isAuthenticated, permissionsLoading, refreshBrokers]);
  useWsSubscription("broker_changed", handleBrokerChanged);

  const value = useMemo<AgentsContextValue>(
    () => ({
      agents,
      refreshBrokers,
    }),
    [agents, refreshBrokers],
  );

  return <AgentsContext.Provider value={value}>{children}</AgentsContext.Provider>;
}

export function useAgentsContext() {
  const ctx = useContext(AgentsContext);
  if (!ctx) throw new Error("useAgentsContext must be used within AgentsProvider");
  return ctx;
}
