import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { maintenanceService, CreateMaintenanceTicketDTO, UpdateMaintenanceTicketDTO, MaintenanceTicket } from "../../../app/services/maintenance.service";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { unwrapApiData } from "../../../lib/axios";

export const useTickets = () => {
  const { currentCompany, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  const ticketsQuery = useQuery({
    queryKey: ["tickets", currentCompany?.id],
    queryFn: async () => {
      const response = await maintenanceService.getAll();
      const ticketsData = unwrapApiData<MaintenanceTicket[]>(response);
      return Array.isArray(ticketsData) ? ticketsData : [];
    },
    enabled: !!currentCompany?.id && isAuthenticated,
    staleTime: 1000 * 60 * 5,
  });

  const addTicketMutation = useMutation({
    mutationFn: async (ticket: Omit<MaintenanceTicket, "id" | "date">) => {
      const dto: CreateMaintenanceTicketDTO = {
        title: ticket.title,
        description: ticket.description,
        status: ticket.status as any,
        priority: ticket.priority as any,
        property_id: ticket.propertyId,
        tenant_id: ticket.tenantId,
        reported_by: ticket.reporter
      };
      const response = await maintenanceService.create(dto);
      return unwrapApiData(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      toast.success("Ticket de manutenção criado!");
    },
    onError: () => toast.error("Erro ao criar ticket de manutenção.")
  });

  const updateTicketMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<MaintenanceTicket> }) => {
      const dto: UpdateMaintenanceTicketDTO = {};
      if (updates.status) dto.status = updates.status as any;
      if (updates.priority) dto.priority = updates.priority as any;
      if (updates.assignedTo) dto.assigned_to = updates.assignedTo;
      if (updates.resolutionDate) dto.resolved_at = updates.resolutionDate;

      const response = await maintenanceService.update(id, dto);
      return unwrapApiData(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      toast.success("Ticket de manutenção atualizado!");
    },
    onError: () => toast.error("Erro ao atualizar ticket de manutenção.")
  });

  return {
    tickets: ticketsQuery.data || [],
    isLoading: ticketsQuery.isLoading,
    isError: ticketsQuery.isError,
    addTicket: async (ticket: Omit<MaintenanceTicket, "id" | "date">) => { await addTicketMutation.mutateAsync(ticket) },
    updateTicket: async (id: string, updates: Partial<MaintenanceTicket>) => { await updateTicketMutation.mutateAsync({ id, updates }) },
    refetch: ticketsQuery.refetch,
  };
};
