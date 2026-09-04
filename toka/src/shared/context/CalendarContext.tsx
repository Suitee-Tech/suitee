import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { toast } from "sonner";
import type {
  Appointment,
  AppointmentPriority,
  AppointmentStatus,
  AppointmentType,
  Lead,
  LeadStatus,
  Property,
} from "../data";
import { formatPropertyAddress } from "../data";
import {
  calendarService,
  type ApiAppointment,
  type CreateAppointmentDTO,
  type UpdateAppointmentDTO,
} from "../services/calendar.service";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
import { useRequestScopeGuard } from "../hooks/useRequestScopeGuard";
import { unwrapApiData } from "../services/api";
import type { Agent } from "../types/agent";

type CalendarContextValue = {
  appointments: Appointment[];
  addAppointment: (apt: Omit<Appointment, "id" | "createdAt">) => Promise<void>;
  updateAppointment: (id: string, updates: Partial<Appointment>) => Promise<void>;
  deleteAppointment: (id: string) => Promise<void>;
};

const CalendarContext = createContext<CalendarContextValue | null>(null);

export function CalendarProvider({
  children,
  isAuthenticated,
  companyId,
  permissionsLoading,
  agents,
  properties,
  leads,
  setLeads,
}: {
  children: ReactNode;
  isAuthenticated: boolean;
  companyId?: string;
  permissionsLoading: boolean;
  agents: Agent[];
  properties: Property[];
  leads: Lead[];
  setLeads: Dispatch<SetStateAction<Lead[]>>;
}) {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const beginScopedRequest = useRequestScopeGuard(`${isAuthenticated}:${companyId ?? ""}`);

  // WS reconciliation protection for optimistic updates
  const calendarMutationRef = useRef<Promise<unknown> | null>(null);
  const calendarVersionRef = useRef(0);
  const calendarCooldownUntilRef = useRef<number>(0);

  const appointmentTypes = useMemo<AppointmentType[]>(
    () => ["Visita", "Reuniao", "Reunião", "Ligacao", "Assinatura", "Vistoria", "Lembrete", "Outro"],
    [],
  );
  const appointmentStatuses = useMemo<AppointmentStatus[]>(
    () => ["Pendente", "Confirmado", "Concluido", "Cancelado", "Reagendado", "Agendado"],
    [],
  );
  const defaultPriority: AppointmentPriority = "Media";

  const calcEndTime = useCallback((start: string) => {
    const parts = start.split(":");
    if (parts.length < 2) return "10:00";
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const endH = (Number.isFinite(h) ? h : 9) + 1;
    const endM = Number.isFinite(m) ? m : 0;
    return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
  }, []);

  const normalizeAppointment = useCallback(
    (apiApt: ApiAppointment, fallback?: Partial<Appointment>): Appointment => {
      const type: AppointmentType = appointmentTypes.includes(apiApt.type as AppointmentType)
        ? (apiApt.type as AppointmentType)
        : fallback?.type || "Outro";

      const rawStatus = apiApt.status === "Concluído" ? "Concluido" : apiApt.status;
      const status: AppointmentStatus = appointmentStatuses.includes(rawStatus as AppointmentStatus)
        ? (rawStatus as AppointmentStatus)
        : fallback?.status || "Agendado";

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
        location: apiApt.property || fallback?.location || "",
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
    },
    [appointmentStatuses, appointmentTypes, calcEndTime],
  );

  const toUpdateAppointmentDTO = useCallback(
    (updates: Partial<Appointment>): UpdateAppointmentDTO => {
      const dto: UpdateAppointmentDTO = {};
      if (updates.title !== undefined) dto.title = updates.title;
      if (updates.date !== undefined) dto.date = updates.date;
      if (updates.time !== undefined) dto.time = updates.time;
      if (updates.endTime !== undefined) dto.endTime = updates.endTime;
      if (updates.type !== undefined) dto.type = updates.type as any;
      if (updates.client !== undefined) dto.client = updates.client;
      if (updates.propertyId !== undefined) {
        dto.propertyId = updates.propertyId;
        const prop = properties.find((p) => p.id === updates.propertyId);
        if (prop) dto.property = `${prop.title} - ${formatPropertyAddress(prop.address)}`;
      }
      if (updates.agentId !== undefined) {
        dto.agentId = updates.agentId;
        const agent = agents.find((a) => a.id === updates.agentId);
        if (agent) dto.agent = agent.name;
      }
      if (updates.leadId !== undefined) dto.leadId = updates.leadId;
      if (updates.priority !== undefined) dto.priority = updates.priority;
      if (updates.status !== undefined) dto.status = updates.status as any;
      if (updates.description !== undefined) dto.description = updates.description;
      return dto;
    },
    [agents, properties],
  );

  const fetchAppointments = useCallback(async () => {
    const isCurrent = beginScopedRequest();

    // Wait for any in-flight calendar mutation to settle.
    const pendingMutation = calendarMutationRef.current;
    if (pendingMutation) {
      try { await pendingMutation; } catch {}
    }

    const fetchVersion = calendarVersionRef.current;

    try {
      const response = await calendarService.getAll();
      const appointmentsData = unwrapApiData<ApiAppointment[]>(response);
      if (!isCurrent()) return;

      // Skip if a newer mutation started or we're within post-mutation cooldown.
      if (calendarVersionRef.current !== fetchVersion) return;
      if (Date.now() < calendarCooldownUntilRef.current) return;

      if (Array.isArray(appointmentsData)) {
        setAppointments(appointmentsData.map((a) => normalizeAppointment(a)));
      } else {
        setAppointments([]);
      }
    } catch (error: any) {
      if (!isCurrent()) return;
      console.error("Erro ao buscar agendamentos:", error.response?.data || error);
    }
  }, [beginScopedRequest, normalizeAppointment]);

  useDataChangeRefresh(["calendar"], fetchAppointments, {
    enabled: isAuthenticated && Boolean(companyId) && !permissionsLoading,
  });

  useEffect(() => {
    if (!isAuthenticated || !companyId || permissionsLoading) {
      setAppointments([]);
      return;
    }
    setAppointments([]);
    fetchAppointments().catch(() => {});
  }, [companyId, fetchAppointments, isAuthenticated, permissionsLoading]);

  useEffect(() => {
    if (appointments.length === 0 || leads.length === 0) return;
    setLeads((prev) =>
      prev.map((lead) => {
        if (lead.status === "Qualificado") {
          const hasVisit = appointments.some(
            (a) => a.leadId === lead.id && a.type === "Visita" && a.status !== "Cancelado" && a.status !== "Concluido",
          );
          if (hasVisit) return { ...lead, status: "Visita Agendada" as LeadStatus };
        }
        return lead;
      }),
    );
  }, [appointments, leads.length, setLeads]);

  const addAppointment = useCallback(
    async (apt: Omit<Appointment, "id" | "createdAt">) => {
      const isCurrent = beginScopedRequest();
      try {
        const agent = agents.find((a) => a.id === apt.agentId);
        const agentName = agent?.name || apt.client || "";

        const prop = apt.propertyId ? properties.find((p) => p.id === apt.propertyId) : undefined;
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
        const apiApt = unwrapApiData<ApiAppointment>(response);
        if (!isCurrent()) return;
        const newApt = normalizeAppointment(apiApt, apt);

        setAppointments((prev) => [newApt, ...prev]);
        toast.success("Agendamento criado!");
      } catch (error: any) {
        if (!isCurrent()) return;
        console.error("Erro ao criar agendamento:", error);
        if (error.response?.status === 409) {
          toast.error("Conflito de horário: já existe um agendamento nesse período para este corretor.");
        } else {
          toast.error("Erro ao criar agendamento.");
        }
      }
    },
    [agents, beginScopedRequest, normalizeAppointment, properties],
  );

  const updateAppointment = useCallback(
    async (id: string, updates: Partial<Appointment>) => {
      const isCurrent = beginScopedRequest();

      // Block WS reconciliation before optimistic update
      let releasePlaceholder: () => void = () => {};
      calendarMutationRef.current = new Promise<void>((r) => { releasePlaceholder = r; });
      ++calendarVersionRef.current;

      setAppointments((prev) => prev.map((a) => (a.id === id ? { ...a, ...updates } : a)));

      const mutationPromise = (async () => {
        try {
          const dto: UpdateAppointmentDTO = toUpdateAppointmentDTO(updates);
          const response = await calendarService.update(id, dto);
          const apiApt = unwrapApiData<ApiAppointment>(response);
          if (apiApt?.id && isCurrent()) {
            setAppointments((prev) => prev.map((a) => (a.id === id ? normalizeAppointment(apiApt, a) : a)));
            calendarCooldownUntilRef.current = Date.now() + 2000;
          }
        } catch (error: any) {
          if (!isCurrent()) return;
          ++calendarVersionRef.current;
          console.error("Erro ao atualizar agendamento:", error);
          const status = error?.response?.status;
          if (status === 404) {
            // O compromisso foi removido/cancelado (ex. cliente cancelou a visita
            // pelo portal) — não existe mais para editar.
            setAppointments((prev) => prev.filter((a) => a.id !== id));
            toast.error("Este compromisso não existe mais (foi cancelado/removido).");
          } else {
            // Fetch authoritative state on failure
            try {
              const response = await calendarService.getAll();
              const data = unwrapApiData<ApiAppointment[]>(response);
              if (data && isCurrent()) {
                setAppointments(data.map((a) => normalizeAppointment(a)));
              }
            } catch {
              // Refetch failed — keep optimistic state
            }
            toast.error("Erro ao atualizar agendamento.");
          }
        }
      })();

      calendarMutationRef.current = mutationPromise;
      releasePlaceholder();
      mutationPromise.finally(() => {
        if (calendarMutationRef.current === mutationPromise) {
          calendarMutationRef.current = null;
        }
      });
    },
    [beginScopedRequest, normalizeAppointment, toUpdateAppointmentDTO],
  );

  const deleteAppointment = useCallback(
    async (id: string) => {
      const isCurrent = beginScopedRequest();
      try {
        await calendarService.delete(id);
        if (!isCurrent()) return;
        setAppointments((prev) => prev.filter((a) => a.id !== id));
        toast.success("Agendamento removido.");
      } catch (error) {
        if (!isCurrent()) return;
        console.error("Erro ao remover agendamento:", error);
        toast.error("Erro ao remover agendamento.");
      }
    },
    [beginScopedRequest],
  );

  const value = useMemo<CalendarContextValue>(
    () => ({
      appointments,
      addAppointment,
      updateAppointment,
      deleteAppointment,
    }),
    [addAppointment, appointments, deleteAppointment, updateAppointment],
  );

  return <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>;
}

export function useCalendarContext() {
  const ctx = useContext(CalendarContext);
  if (!ctx) throw new Error("useCalendarContext must be used within CalendarProvider");
  return ctx;
}
