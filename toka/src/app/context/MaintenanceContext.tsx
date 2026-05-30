import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { MaintenanceTicket } from "../services/maintenance.service";

type MaintenanceContextValue = {
  tickets: MaintenanceTicket[];
  isTicketsLoading: boolean;
  ticketsError: string | null;
  reloadTickets: () => Promise<void>;
  addTicket: (ticket: Omit<MaintenanceTicket, "id" | "date">) => Promise<void>;
  updateTicket: (id: string, updates: Partial<MaintenanceTicket>) => Promise<void>;
};

const MaintenanceContext = createContext<MaintenanceContextValue | null>(null);

export function MaintenanceProvider({
  tickets,
  isTicketsLoading,
  ticketsError,
  reloadTickets,
  addTicket,
  updateTicket,
  children,
}: MaintenanceContextValue & { children: ReactNode }) {
  const value = useMemo<MaintenanceContextValue>(
    () => ({
      tickets,
      isTicketsLoading,
      ticketsError,
      reloadTickets,
      addTicket,
      updateTicket,
    }),
    [addTicket, isTicketsLoading, reloadTickets, tickets, ticketsError, updateTicket],
  );

  return <MaintenanceContext.Provider value={value}>{children}</MaintenanceContext.Provider>;
}

export function useMaintenanceContext() {
  const ctx = useContext(MaintenanceContext);
  if (!ctx) throw new Error("useMaintenanceContext must be used within MaintenanceProvider");
  return ctx;
}

