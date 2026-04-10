import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { calendarService, CreateAppointmentDTO, UpdateAppointmentDTO, ApiAppointment } from "../../../app/services/calendar.service";
import { Appointment, appointmentTypes, appointmentStatuses, AppointmentType, AppointmentStatus, AppointmentPriority, defaultPriority } from "../../../app/data";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { unwrapApiData } from "../../../lib/axios";
import { useProperties } from "../../properties/api/useProperties";
import { useCRM } from "../../../app/context/CRMContext";

const calcEndTime = (start: string) => {
  const [hStr, mStr] = start.split(":");
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  const endH = (Number.isFinite(h) ? h : 9) + 1;
  const endM = Number.isFinite(m) ? m : 0;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
};

export const normalizeAppointment = (apiApt: ApiAppointment, fallback?: Partial<Appointment>): Appointment => {
  const type: AppointmentType = appointmentTypes.includes(apiApt.type as AppointmentType) ? (apiApt.type as AppointmentType) : (fallback?.type || "Outro");
  const rawStatus = apiApt.status === "Concluído" ? "Concluido" : apiApt.status;
  const status: AppointmentStatus = appointmentStatuses.includes(rawStatus as AppointmentStatus) ? (rawStatus as AppointmentStatus) : (fallback?.status || "Agendado");

  const time = apiApt.time || fallback?.time || "09:00";
  const endTime = apiApt.endTime || fallback?.endTime || calcEndTime(time);

  return {
    id: apiApt.id,
    title: apiApt.title || fallback?.title || "",
    client: apiApt.client || fallback?.client || "",
    type,
    date: apiApt.date || fallback?.date || new Date().toISOString().split("T")[0],
    time,
    endTime,
    location: fallback?.location || "",
    status,
    priority: (apiApt.priority as AppointmentPriority) || fallback?.priority || defaultPriority,
    description: apiApt.description ?? fallback?.description,
    notes: fallback?.notes,
    agentId: apiApt.agentId || fallback?.agentId,
    propertyId: apiApt.propertyId || fallback?.propertyId,
    contractId: fallback?.contractId,
    leadId: apiApt.leadId || fallback?.leadId,
    isAllDay: fallback?.isAllDay,
    reminder: fallback?.reminder,
    createdAt: apiApt.createdAt || fallback?.createdAt || new Date().toISOString(),
  };
};

export const useAppointments = () => {
  const { currentCompany, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const { properties } = useProperties();
  const { agents } = useCRM();

  const appointmentsQuery = useQuery({
    queryKey: ["appointments", currentCompany?.id],
    queryFn: async () => {
      const response = await calendarService.getAll();
      const appointmentsData = unwrapApiData<ApiAppointment[]>(response);
      return Array.isArray(appointmentsData) ? appointmentsData.map((a) => normalizeAppointment(a)) : [];
    },
    enabled: !!currentCompany?.id && isAuthenticated,
    staleTime: 1000 * 60 * 5,
  });

  const addAppointmentMutation = useMutation({
    mutationFn: async (apt: Omit<Appointment, "id" | "createdAt">) => {
      const agent = agents.find(a => a.id === apt.agentId);
      const agentName = agent?.name || apt.client || '';

      const prop = apt.propertyId ? properties.find(p => p.id === apt.propertyId) : undefined;
      const formatPropertyAddress = (addr: any) => `${addr?.street || ''}, ${addr?.number || ''} - ${addr?.neighborhood || ''}`;
      const propertyName = prop ? `${prop.title} - ${formatPropertyAddress(prop.address)}` : undefined;

      const dto: CreateAppointmentDTO = {
        title: apt.title,
        date: apt.date,
        time: apt.time,
        endTime: apt.endTime,
        type: apt.type,
        client: apt.client,
        agent: agentName,
        agentId: apt.agentId,
        property: propertyName,
        propertyId: apt.propertyId,
        leadId: apt.leadId,
        priority: apt.priority,
        description: apt.description,
        status: apt.status,
      };

      const response = await calendarService.create(dto);
      return normalizeAppointment(unwrapApiData<ApiAppointment>(response), apt);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("Agendamento criado!");
    },
    onError: (error: any) => {
      if (error.response?.status === 409) {
        toast.error("Conflito de horário: já existe um agendamento nesse período para este corretor.");
      } else {
        toast.error("Erro ao criar agendamento.");
      }
    }
  });

  const updateAppointmentMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Appointment> }) => {
      const dto: UpdateAppointmentDTO = {};
      if (updates.title !== undefined) dto.title = updates.title;
      if (updates.date !== undefined) dto.date = updates.date;
      if (updates.time !== undefined) dto.time = updates.time;
      if (updates.endTime !== undefined) dto.endTime = updates.endTime;
      if (updates.type !== undefined) dto.type = updates.type as any;
      if (updates.client !== undefined) dto.client = updates.client;
      if (updates.propertyId !== undefined) {
        dto.propertyId = updates.propertyId;
        const prop = properties.find(p => p.id === updates.propertyId);
        const formatPropertyAddress = (addr: any) => `${addr?.street || ''}, ${addr?.number || ''} - ${addr?.neighborhood || ''}`;
        if (prop) dto.property = `${prop.title} - ${formatPropertyAddress(prop.address)}`;
      }
      if (updates.agentId !== undefined) {
        dto.agentId = updates.agentId;
        const agent = agents.find(a => a.id === updates.agentId);
        if (agent) dto.agent = agent.name;
      }
      if (updates.leadId !== undefined) dto.leadId = updates.leadId;
      if (updates.priority !== undefined) dto.priority = updates.priority;
      if (updates.status !== undefined) dto.status = updates.status as any;
      if (updates.description !== undefined) dto.description = updates.description;

      const response = await calendarService.update(id, dto);
      return normalizeAppointment(unwrapApiData<ApiAppointment>(response));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("Agendamento atualizado!");
    },
    onError: (error: any) => {
      if (error.response?.status === 409) {
        toast.error("Conflito de horário: já existe um agendamento nesse período.");
      } else {
        toast.error("Erro ao atualizar agendamento.");
      }
    }
  });

  const deleteAppointmentMutation = useMutation({
    mutationFn: async (id: string) => {
      await calendarService.delete(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("Agendamento removido.");
    },
    onError: () => {
      toast.error("Erro ao remover agendamento.");
    }
  });

  return {
    appointments: appointmentsQuery.data || [],
    isLoading: appointmentsQuery.isLoading,
    isError: appointmentsQuery.isError,
    addAppointment: async (apt: Omit<Appointment, "id" | "createdAt">) => { await addAppointmentMutation.mutateAsync(apt) },
    updateAppointment: async (id: string, updates: Partial<Appointment>) => { await updateAppointmentMutation.mutateAsync({ id, updates }) },
    deleteAppointment: async (id: string) => { await deleteAppointmentMutation.mutateAsync(id) },
    refetch: appointmentsQuery.refetch,
  };
};
