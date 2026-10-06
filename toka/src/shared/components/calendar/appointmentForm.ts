import type { Appointment, AppointmentPriority, AppointmentStatus, AppointmentType } from "../../data";

/**
 * Regras puras do compromisso (agenda): valores iniciais, conversão de um
 * compromisso existente para o formulário e validação.
 *
 * Vive fora das páginas porque o MESMO compromisso é criado/editado em dois
 * lugares — a agenda completa (`pages/Calendar`) e a página de detalhes do lead,
 * que agenda no contexto daquele cliente. Regra duplicada é regra que diverge:
 * aqui a validação é uma só, e o formulário do lead não pode aceitar o que a
 * agenda recusa.
 */
export interface AppointmentFormValues {
  title: string;
  client: string;
  type: AppointmentType;
  date: string;
  time: string;
  endTime: string;
  location: string;
  status: AppointmentStatus;
  priority: AppointmentPriority;
  description: string;
  notes: string;
  agentId: string;
  propertyId: string;
  contractId: string;
  leadId: string;
  isAllDay: boolean;
  reminder: number;
  visibility: "team" | "private";
}

export const EMPTY_APPOINTMENT_FORM: AppointmentFormValues = {
  title: "",
  client: "",
  type: "Visita",
  date: "",
  time: "09:00",
  endTime: "10:00",
  location: "",
  status: "Pendente",
  priority: "Media",
  description: "",
  notes: "",
  agentId: "",
  propertyId: "",
  contractId: "",
  leadId: "",
  isAllDay: false,
  reminder: 30,
  visibility: "team",
};

/** Converte um compromisso existente no estado do formulário (modo edição). */
export function appointmentFormFrom(apt: Appointment): AppointmentFormValues {
  return {
    title: apt.title ?? "",
    client: apt.client ?? "",
    type: apt.type,
    date: apt.date,
    time: apt.time,
    endTime: apt.endTime ?? "",
    location: apt.location ?? "",
    status: apt.status,
    priority: apt.priority,
    description: apt.description ?? "",
    notes: apt.notes ?? "",
    agentId: apt.agentId ?? "",
    propertyId: apt.propertyId ?? "",
    contractId: apt.contractId ?? "",
    leadId: apt.leadId ?? "",
    isAllDay: apt.isAllDay ?? false,
    reminder: apt.reminder ?? 30,
    visibility: apt.visibility === "private" ? "private" : "team",
  };
}

/**
 * Devolve os problemas que impedem de salvar. Mensagens iguais às que a agenda
 * já mostrava — o operador aprende uma vez.
 *
 * `editing` é o compromisso original: reagendar um compromisso que já começou é
 * permitido (o operador está corrigindo o registro), marcar um novo no passado
 * não é.
 */
export function validateAppointmentForm(
  form: AppointmentFormValues,
  options: { editing?: Appointment | null; now?: Date } = {},
): string[] {
  const { editing = null, now = new Date() } = options;
  const errors: string[] = [];

  if (!form.title.trim()) errors.push("Título");
  if (form.visibility !== "private" && !form.client.trim()) errors.push("Cliente");
  if (!form.date) errors.push("Data");
  if (!form.time) errors.push("Hora");
  if (form.time && form.endTime && form.time >= form.endTime) {
    errors.push("Horário de fim deve ser posterior ao início");
  }
  if (form.date && form.time) {
    const scheduled = new Date(`${form.date}T${form.time}:00`);
    const keepsOriginalSlot = editing !== null && form.date === editing.date && form.time === editing.time;
    if (scheduled <= now && !keepsOriginalSlot) {
      errors.push("Não é possível agendar no passado");
    }
  }
  return errors;
}

/** Título sugerido ao agendar a partir do lead — o operador ajusta se quiser. */
export function suggestedAppointmentTitle(type: AppointmentType, leadName: string): string {
  const name = leadName.trim();
  if (!name) return type;
  return `${type} — ${name}`;
}
