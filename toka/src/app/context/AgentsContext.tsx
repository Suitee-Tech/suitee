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
import settingsService from "../services/settings.service";
import { useAuth } from "./AuthContext";
import { useWsSubscription } from "../hooks/useWsSubscription";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { getAvatarThumbUrl } from "../lib/media";
import { retry } from "../lib/retry";
import { readAgentsCache, writeAgentsCache } from "../lib/agentsCache";
import type { Agent } from "../types/agent";

type AgentsContextValue = {
  agents: Agent[];
  refreshBrokers: () => Promise<void>;
};

const AgentsContext = createContext<AgentsContextValue | null>(null);

export function AgentsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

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
    async (companyId: string, initialBrokers: BrokerDTO[]) => {
      try {
        const members = await settingsService.listCompanyMembers(companyId);

        try {
          await settingsService.getPermissions();
        } catch (e) {
          console.warn("[brokers] permissões não disponíveis para sync de roleta", e);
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
            writeAgentsCache(companyId, mapped);
          } catch (e) {
            console.warn("[brokers] refetch pós-sync falhou; mantendo agents anteriores", e);
          }
        }
      } catch (e) {
        console.warn("[brokers] sync com membros da empresa falhou (silencioso)", e);
      }
    },
    [mapBrokersToAgents],
  );

  const refreshBrokers = useCallback(async () => {
    const companyId = user?.current_company_id || user?.companies?.[0]?.id || "";

    if (companyId) {
      const cached = readAgentsCache(companyId);
      if (cached && cached.length > 0) {
        setAgents(cached);
      }
    }

    let brokersData: BrokerDTO[] = [];
    try {
      const response = await retry(
        () => brokerService.getAll(),
        {
          attempts: 3,
          baseDelayMs: 500,
          onRetry: (attempt, err) => {
            console.warn(`[brokers] tentativa ${attempt} falhou, retentando...`, err);
          },
        },
      );
      brokersData = response.data?.data || [];

      const mappedAgents = mapBrokersToAgents(brokersData);
      setAgents(mappedAgents);
      if (companyId) writeAgentsCache(companyId, mappedAgents);
    } catch (error) {
      console.error("Erro ao buscar corretores após retries:", error);
    }

    if (!companyId) return;
    void syncBrokersWithMembers(companyId, brokersData);
  }, [mapBrokersToAgents, syncBrokersWithMembers, user?.companies, user?.current_company_id]);

  useEffect(() => {
    if (!isAuthenticated) {
      setAgents([]);
      return;
    }

    const companyId = user?.current_company_id || user?.companies?.[0]?.id;
    if (!companyId || permissionsLoading) return;

    setAgents([]);
    if (can("brokers:read")) {
      void refreshBrokers();
    }
  }, [can, isAuthenticated, permissionsLoading, refreshBrokers, user?.companies, user?.current_company_id]);

  useEffect(() => {
    if (!isAuthenticated || !user?.current_company_id || permissionsLoading) return;
    if (!can("brokers:read")) return;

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
  }, [can, isAuthenticated, permissionsLoading, refreshBrokers, user?.current_company_id]);

  const handleBrokerChanged = useCallback(() => {
    if (!isAuthenticated || !user?.current_company_id || permissionsLoading) return;
    if (!can("brokers:read")) return;
    refreshBrokers().catch(() => {});
  }, [can, isAuthenticated, permissionsLoading, refreshBrokers, user?.current_company_id]);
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
