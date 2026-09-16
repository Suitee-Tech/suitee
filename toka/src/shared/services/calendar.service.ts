import api from "./api";

interface ApiAppointmentRaw {
  id: string;
  display_id?: string;
  title: string;
  date: string;
  time: string;
  end_time: string;
  type: string;
  priority?: string;
  client: string;
  client_id?: string;
  lead_id?: string;
  property?: string;
  property_id?: string;
  agent?: string;
  agent_id?: string;
  customer_account_id?: string;
  deal_id?: string;
  status: string;
  description?: string;
  created_at?: string;
  updated_at?: string;
}

export interface ApiAppointment {
  id: string;
  displayId?: string;
  title: string;
  date: string;
  time: string;
  endTime: string;
  type: "Visita" | "Reunião" | "Reuniao" | "Vistoria" | "Outro" | "Ligacao" | "Assinatura" | "Lembrete";
  client: string;
  clientId?: string;
  leadId?: string;
  property?: string;
  propertyId?: string;
  agent?: string;
  agentId?: string;
  customerAccountId?: string;
  dealId?: string;
  requestedByClient?: boolean;
  priority?: string;
  status: "Agendado" | "Concluído" | "Concluido" | "Cancelado" | "Pendente" | "Confirmado" | "Reagendado";
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateAppointmentDTO {
  title: string;
  date: string;
  time: string;
  endTime: string;
  type: string;
  client: string;
  agent: string;
  agentId?: string;
  property?: string;
  propertyId?: string;
  leadId?: string;
  priority?: string;
  description?: string;
  status?: string;
}

export interface UpdateAppointmentDTO {
  title?: string;
  date?: string;
  time?: string;
  endTime?: string;
  type?: string;
  client?: string;
  agent?: string;
  agentId?: string;
  property?: string;
  propertyId?: string;
  leadId?: string;
  priority?: string;
  description?: string;
  status?: string;
}

function fromApi(raw: ApiAppointmentRaw): ApiAppointment {
  return {
    id: raw.id,
    displayId: raw.display_id,
    title: raw.title,
    date: raw.date,
    time: raw.time,
    endTime: raw.end_time,
    type: raw.type as ApiAppointment["type"],
    priority: raw.priority,
    client: raw.client,
    clientId: raw.client_id,
    leadId: raw.lead_id,
    property: raw.property,
    propertyId: raw.property_id,
    agent: raw.agent,
    agentId: raw.agent_id,
    customerAccountId: raw.customer_account_id,
    dealId: raw.deal_id,
    requestedByClient: Boolean(raw.customer_account_id || (raw.lead_id && /^Portal/i.test(raw.agent ?? ""))),
    status: raw.status as ApiAppointment["status"],
    description: raw.description,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  };
}

function toApiPayload(data: CreateAppointmentDTO | UpdateAppointmentDTO): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (data.title !== undefined) payload.title = data.title;
  if (data.date !== undefined) payload.date = data.date;
  if (data.time !== undefined) payload.time = data.time;
  if (data.endTime !== undefined) payload.end_time = data.endTime;
  if (data.type !== undefined) payload.type = data.type;
  if (data.priority !== undefined) payload.priority = data.priority;
  if (data.client !== undefined) payload.client = data.client;
  if (data.agent !== undefined) payload.agent = data.agent;
  if (data.agentId !== undefined) payload.agent_id = data.agentId;
  if (data.property !== undefined) payload.property = data.property;
  if (data.propertyId !== undefined) payload.property_id = data.propertyId;
  if (data.leadId !== undefined) payload.lead_id = data.leadId;
  if (data.description !== undefined) payload.description = data.description;
  if ((data as UpdateAppointmentDTO).status !== undefined) payload.status = (data as UpdateAppointmentDTO).status;
  return payload;
}

class CalendarService {
  private readonly baseUrl = "/appointments";

  async getAll(params?: { startDate?: string; endDate?: string; agentId?: string }) {
    const snakeParams: Record<string, string> = {};
    if (params?.startDate) snakeParams.start_date = params.startDate;
    if (params?.endDate) snakeParams.end_date = params.endDate;
    if (params?.agentId) snakeParams.agent_id = params.agentId;
    const items: ApiAppointment[] = [];
    const seen = new Set<string>();
    const limit = 100;
    let offset = 0;
    let meta: any;
    while (true) {
      const response = await api.get<{ data: ApiAppointmentRaw[]; meta: any }>(this.baseUrl, {
        params: { ...snakeParams, limit, offset },
      });
      const raw = response.data;
      if (!Array.isArray(raw.data)) throw new Error("Resposta inválida da agenda.");
      meta = raw.meta;
      const before = items.length;
      for (const appointment of raw.data) {
        if (!seen.has(appointment.id)) {
          seen.add(appointment.id);
          items.push(fromApi(appointment));
        }
      }
      offset += raw.data.length;
      const total = Number(meta?.total);
      const hasTotal = meta?.total != null && Number.isFinite(total);
      if (hasTotal ? items.length >= total : raw.data.length < limit) break;
      if (items.length === before) throw new Error("A agenda retornou uma lista incompleta.");
    }
    return { data: items, meta };
  }

  async getById(id: string) {
    const response = await api.get<{ data: ApiAppointmentRaw }>(`${this.baseUrl}/${id}`);
    return { data: fromApi(response.data.data) };
  }

  async create(data: CreateAppointmentDTO) {
    const response = await api.post<{ data: ApiAppointmentRaw }>(this.baseUrl, toApiPayload(data));
    return { data: fromApi(response.data.data) };
  }

  async update(id: string, data: UpdateAppointmentDTO) {
    const response = await api.put<{ data: ApiAppointmentRaw }>(`${this.baseUrl}/${id}`, toApiPayload(data));
    return { data: fromApi(response.data.data) };
  }

  async delete(id: string) {
    return api.delete(`${this.baseUrl}/${id}`);
  }
}

export const calendarService = new CalendarService();
