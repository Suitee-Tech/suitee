import portalApi from "./portal-api";

export interface PortalNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  content?: string;
  link?: string;
  is_read: boolean;
  created_at: string;
}

export type PortalNotificationLink = {
  pathname: string;
  search?: string;
};

export const getPortalNotificationLink = (n: PortalNotification): PortalNotificationLink | null => {
  const link = (n.link || "").trim();
  if (!link) return null;
  if (/^https?:\/\//i.test(link)) return null;
  const normalized = link.startsWith("/") ? link : `/${link}`;
  if (!normalized.startsWith("/portal/")) return null;
  const [pathname, search] = normalized.split("?");
  return { pathname, search: search ? `?${search}` : "" };
};

export interface PortalNotificationListResponse {
  items: PortalNotification[];
  total: number;
}

export const portalNotificationService = {
  getList: async (limit: number = 20, offset: number = 0): Promise<PortalNotificationListResponse> => {
    const response = await portalApi.get("/notifications/inapp", { params: { limit, offset } });
    const data = response.data;
    if (data && typeof data === "object" && "data" in data) {
      const inner = (data as any).data;
      const itemsRaw = Array.isArray(inner) ? inner : Array.isArray(inner?.items) ? inner.items : [];
      return {
        items: itemsRaw.map((n: any) => ({
          ...n,
          message: n?.message ?? n?.content ?? "",
        })),
        total: typeof (data as any)?.meta?.total === "number" ? (data as any).meta.total : typeof inner?.total === "number" ? inner.total : 0,
      };
    }
    return {
      items: (Array.isArray((data as any)?.items) ? (data as any).items : []).map((n: any) => ({
        ...n,
        message: n?.message ?? n?.content ?? "",
      })),
      total: typeof (data as any)?.total === "number" ? (data as any).total : 0,
    };
  },

  getUnreadCount: async (): Promise<number> => {
    const response = await portalApi.get("/notifications/inapp/unread-count");
    const data = response.data;
    if (data && typeof data === "object" && "data" in data) {
      const inner = (data as any).data;
      return typeof inner?.count === "number" ? inner.count : 0;
    }
    return typeof (data as any)?.count === "number" ? (data as any).count : 0;
  },

  markAsRead: async (id: string): Promise<void> => {
    await portalApi.put(`/notifications/inapp/${id}/read`);
  },

  markAllAsRead: async (): Promise<void> => {
    await portalApi.put("/notifications/inapp/read-all");
  }
};
