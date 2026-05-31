import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Agent } from "../types/agent";

type AgentsContextValue = {
  agents: Agent[];
  refreshBrokers: () => Promise<void>;
};

const AgentsContext = createContext<AgentsContextValue | null>(null);

export function AgentsProvider({
  agents,
  refreshBrokers,
  children,
}: {
  agents: Agent[];
  refreshBrokers: () => Promise<void>;
  children: ReactNode;
}) {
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
