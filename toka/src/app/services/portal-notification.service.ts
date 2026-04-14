import portalApi from "./portal-api";

export interface PortalNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link?: string;
  is_read: boolean;
  created_at: string;
}

export interface PortalNotificationListResponse {
  items: PortalNotification[];
  total: number;
}

export const portalNotificationService = {
  getList: async (limit: number = 20, offset: number = 0): Promise<PortalNotificationListResponse> => {
    const response = await portalApi.get("/notifications/inapp", { params: { limit, offset } });
    return response.data;
  },

  getUnreadCount: async (): Promise<number> => {
    const response = await portalApi.get("/notifications/inapp/unread-count");
    return response.data.count;
  },

  markAsRead: async (id: string): Promise<void> => {
    await portalApi.post(`/notifications/inapp/${id}/read`);
  },

  markAllAsRead: async (): Promise<void> => {
    await portalApi.post("/notifications/inapp/read-all");
  }
};
