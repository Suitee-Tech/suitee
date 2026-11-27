import portalApi from "./portal-api";

export interface PortalNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  content?: string;
  link?: string;
  data?: Record<string, unknown>;
  priority?: "urgent" | "important" | "normal";
  is_read: boolean;
  created_at: string;
}

export type PortalNotificationLink = {
  pathname: string;
  search?: string;
};

const dealLink = (data: Record<string, unknown>): PortalNotificationLink | null => {
  const dealId = typeof data.deal_id === "string" ? data.deal_id : null;
  return dealId ? { pathname: `/portal/deals/${encodeURIComponent(dealId)}` } : null;
};

const PORTAL_PATHS_BY_TYPE: Record<string, (data: Record<string, unknown>) => PortalNotificationLink | null> = {
  chat_message: (data) => {
    const channelId = typeof data.channel_id === "string" ? data.channel_id : null;
    return channelId
      ? { pathname: "/portal/mensagens", search: `?channel=${encodeURIComponent(channelId)}` }
      : { pathname: "/portal/mensagens" };
  },
  deal_status_changed: dealLink,
  "proposal.sent": dealLink,
  "proposal.responded": dealLink,
  "signer.invited": dealLink,
  "checklist.solicited": dealLink,
  "appointment.updated": (data) => dealLink(data) ?? { pathname: "/portal" },
  "appointment.cancelled": (data) => dealLink(data) ?? { pathname: "/portal" },
  "invoice.paid": (data) => {
    const chargeId = typeof data.charge_id === "string" ? data.charge_id : null;
    return chargeId
      ? { pathname: "/portal/financas", search: `?charge=${encodeURIComponent(chargeId)}` }
      : { pathname: "/portal/financas" };
  },
  "invoice.due": (data) => {
    const chargeId = typeof data.charge_id === "string" ? data.charge_id : null;
    return chargeId
      ? { pathname: "/portal/financas", search: `?charge=${encodeURIComponent(chargeId)}` }
      : { pathname: "/portal/financas" };
  },
  "ticket.updated": (data) => {
    const ticketId = typeof data.ticket_id === "string" ? data.ticket_id : null;
    return ticketId
      ? { pathname: "/portal/chamados", search: `?ticket=${encodeURIComponent(ticketId)}` }
      : { pathname: "/portal/chamados" };
  },
};

export const getPortalNotificationLink = (n: PortalNotification): PortalNotificationLink | null => {
  const link = (n.link || "").trim();
  if (link) {
    if (/^https?:\/\//i.test(link)) return null;
    const normalized = link.startsWith("/") ? link : `/${link}`;
    if (normalized.startsWith("/portal/")) {
      const [pathname, search] = normalized.split("?");
      return { pathname, search: search ? `?${search}` : "" };
    }
  }

  const resolver = PORTAL_PATHS_BY_TYPE[n.type];
  if (resolver) return resolver(n.data || {});
  return null;
};

export interface PortalNotificationListResponse {
  items: PortalNotification[];
  total: number;
}

/** Converte dado bruto de notificação em PortalNotification normalizado */
function normalizeNotif(n: unknown): PortalNotification {
  const raw = n as Record<string, unknown>;
  return {
    ...(raw as Omit<PortalNotification, "message">),
    message: typeof raw?.message === "string" ? raw.message : typeof raw?.content === "string" ? raw.content : "",
  };
}

/** Extrai array de itens de um objeto de resposta desconhecido */
function extractItems(data: unknown): unknown[] {
  const d = data as Record<string, unknown> | null;
  if (Array.isArray(d)) return d;
  if (Array.isArray(d?.items)) return d!.items as unknown[];
  return [];
}

/** Extrai total numérico de um objeto de resposta desconhecido */
function extractTotal(data: unknown): number {
  const d = data as Record<string, unknown> | null;
  const meta = d?.meta as Record<string, unknown> | undefined;
  if (typeof meta?.total === "number") return meta.total;
  if (typeof d?.total === "number") return d.total;
  return 0;
}

export const portalNotificationService = {
  getList: async (limit: number = 20, offset: number = 0): Promise<PortalNotificationListResponse> => {
    const response = await portalApi.get("/notifications/inapp", { params: { limit, offset } });
    const data = response.data as Record<string, unknown>;
    // Suporta tanto {data: [...]} quanto {items: [...], total: N}
    const inner = data && "data" in data ? data.data : data;
    const itemsRaw = extractItems(inner);
    return {
      items: itemsRaw.map(normalizeNotif),
      total: extractTotal(data && "data" in data ? data : inner),
    };
  },

  getUnreadCount: async (): Promise<number> => {
    const response = await portalApi.get("/notifications/inapp/unread-count");
    const data = response.data as Record<string, unknown>;
    const inner = data && "data" in data ? (data.data as Record<string, unknown>) : data;
    return typeof inner?.count === "number" ? inner.count : 0;
  },

  markAsRead: async (id: string): Promise<void> => {
    await portalApi.put(`/notifications/inapp/${id}/read`);
  },

  markAllAsRead: async (): Promise<void> => {
    await portalApi.put("/notifications/inapp/read-all");
  },
};
