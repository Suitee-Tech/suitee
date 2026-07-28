import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "./PermissionsContext";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
import { useRequestScopeGuard } from "../hooks/useRequestScopeGuard";
import { unwrapApiData } from "../services/api";
import {
  maintenanceService,
  type CreateMaintenanceTicketDTO,
  type MaintenanceTicket,
  type UpdateMaintenanceTicketDTO,
} from "../services/maintenance.service";

type MaintenanceContextValue = {
  tickets: MaintenanceTicket[];
  isTicketsLoading: boolean;
  ticketsError: string | null;
  reloadTickets: () => Promise<void>;
  addTicket: (ticket: Omit<MaintenanceTicket, "id" | "date">) => Promise<void>;
  updateTicket: (id: string, updates: Partial<MaintenanceTicket>) => Promise<void>;
};

const MaintenanceContext = createContext<MaintenanceContextValue | null>(null);

export function MaintenanceProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [isTicketsLoading, setIsTicketsLoading] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const companyId = user?.current_company_id || user?.companies?.[0]?.id;
  const beginScopedRequest = useRequestScopeGuard(`${isAuthenticated}:${companyId ?? ""}`);
  const previousScopeRef = useRef(`${isAuthenticated}:${companyId ?? ""}`);

  const fetchTickets = useCallback(async () => {
    const isCurrent = beginScopedRequest();
    setIsTicketsLoading(true);
    setTicketsError(null);
    try {
      const response = await maintenanceService.getAll();
      const ticketsData = unwrapApiData<MaintenanceTicket[]>(response);
      if (!isCurrent()) return;
      if (Array.isArray(ticketsData)) setTickets(ticketsData);
    } catch {
      if (!isCurrent()) return;
      setTicketsError("Não foi possível carregar as solicitações de manutenção.");
    } finally {
      if (isCurrent()) setIsTicketsLoading(false);
    }
  }, [beginScopedRequest]);

  const addTicket = useCallback(
    async (ticket: Omit<MaintenanceTicket, "id" | "date">) => {
      const isCurrent = beginScopedRequest();
      try {
        const dto: CreateMaintenanceTicketDTO = {
          type: ticket.type,
          category: ticket.category,
          property_id: ticket.property_id,
          contract_id: ticket.contract_id,
          property_title: ticket.property_title,
          requester: ticket.requester,
          profile: ticket.profile,
          priority: ticket.priority,
          description: ticket.description,
        };

        const response = await maintenanceService.create(dto);
        if (!isCurrent()) return;
        const newTicket = unwrapApiData<MaintenanceTicket>(response);

        setTickets((prev) => [newTicket, ...prev]);
        toast.success("Ticket criado com sucesso!");
      } catch (error) {
        if (!isCurrent()) return;
        console.error("Erro ao criar ticket:", error);
        toast.error("Erro ao criar ticket.");
      }
    },
    [beginScopedRequest],
  );

  const updateTicket = useCallback(
    async (id: string, updates: Partial<MaintenanceTicket>) => {
      const isCurrent = beginScopedRequest();
      setTickets((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));

      try {
        const { status, ...rest } = updates as Partial<MaintenanceTicket> & { status?: string };
        if (status) {
          await maintenanceService.changeStatus(id, status);
          if (!isCurrent()) return;
        }
        if (Object.keys(rest).length > 0) {
          const dto: UpdateMaintenanceTicketDTO = { ...rest };
          await maintenanceService.update(id, dto);
        }
      } catch (error) {
        if (!isCurrent()) return;
        console.error("Erro ao atualizar ticket:", error);
        void fetchTickets();
        toast.error("Erro ao atualizar ticket.");
      }
    },
    [beginScopedRequest, fetchTickets],
  );

  useDataChangeRefresh(["maintenance"], fetchTickets, {
    enabled:
      isAuthenticated &&
      Boolean(user?.current_company_id || user?.companies?.[0]?.id) &&
      !permissionsLoading &&
      can("rentals:inspect"),
  });

  useEffect(() => {
    const scope = `${isAuthenticated}:${companyId ?? ""}`;
    const scopeChanged = previousScopeRef.current !== scope;
    previousScopeRef.current = scope;

    if (!isAuthenticated) {
      setTickets([]);
      setIsTicketsLoading(false);
      setTicketsError(null);
      return;
    }

    if (scopeChanged) {
      setTickets([]);
      setIsTicketsLoading(false);
      setTicketsError(null);
    }
    if (!companyId || permissionsLoading) return;

    if (!can("rentals:inspect")) {
      setTickets([]);
      setIsTicketsLoading(false);
      setTicketsError(null);
      return;
    }
    void fetchTickets();
  }, [can, companyId, fetchTickets, isAuthenticated, permissionsLoading]);

  const value = useMemo<MaintenanceContextValue>(
    () => ({
      tickets,
      isTicketsLoading,
      ticketsError,
      reloadTickets: fetchTickets,
      addTicket,
      updateTicket,
    }),
    [addTicket, fetchTickets, isTicketsLoading, tickets, ticketsError, updateTicket],
  );

  return <MaintenanceContext.Provider value={value}>{children}</MaintenanceContext.Provider>;
}

export function useMaintenanceContext() {
  const ctx = useContext(MaintenanceContext);
  if (!ctx) throw new Error("useMaintenanceContext must be used within MaintenanceProvider");
  return ctx;
}
