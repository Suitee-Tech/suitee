import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "./PermissionsContext";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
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

  const fetchTickets = useCallback(async () => {
    setIsTicketsLoading(true);
    setTicketsError(null);
    try {
      const response = await maintenanceService.getAll();
      const ticketsData = unwrapApiData<MaintenanceTicket[]>(response);
      if (Array.isArray(ticketsData)) setTickets(ticketsData);
    } catch {
      setTicketsError("Não foi possível carregar as solicitações de manutenção.");
    } finally {
      setIsTicketsLoading(false);
    }
  }, []);

  const addTicket = useCallback(async (ticket: Omit<MaintenanceTicket, "id" | "date">) => {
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
      const newTicket = unwrapApiData<MaintenanceTicket>(response);

      setTickets((prev) => [newTicket, ...prev]);
      toast.success("Ticket criado com sucesso!");
    } catch (error) {
      console.error("Erro ao criar ticket:", error);
      toast.error("Erro ao criar ticket.");
    }
  }, []);

  const updateTicket = useCallback(
    async (id: string, updates: Partial<MaintenanceTicket>) => {
      setTickets((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));

      try {
        const { status, ...rest } = updates as Partial<MaintenanceTicket> & { status?: string };
        if (status) {
          await maintenanceService.changeStatus(id, status);
        }
        if (Object.keys(rest).length > 0) {
          const dto: UpdateMaintenanceTicketDTO = { ...rest };
          await maintenanceService.update(id, dto);
        }
      } catch (error) {
        console.error("Erro ao atualizar ticket:", error);
        void fetchTickets();
        toast.error("Erro ao atualizar ticket.");
      }
    },
    [fetchTickets],
  );

  useDataChangeRefresh(["maintenance"], fetchTickets, {
    enabled:
      isAuthenticated &&
      Boolean(user?.current_company_id || user?.companies?.[0]?.id) &&
      !permissionsLoading &&
      can("rentals:inspect"),
  });

  useEffect(() => {
    if (!isAuthenticated) {
      setTickets([]);
      setIsTicketsLoading(false);
      setTicketsError(null);
      return;
    }

    const companyId = user?.current_company_id || user?.companies?.[0]?.id;
    if (!companyId || permissionsLoading) return;

    setTickets([]);
    setIsTicketsLoading(false);
    setTicketsError(null);

    if (can("rentals:inspect")) {
      void fetchTickets();
    }
  }, [can, fetchTickets, isAuthenticated, permissionsLoading, user?.companies, user?.current_company_id]);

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
