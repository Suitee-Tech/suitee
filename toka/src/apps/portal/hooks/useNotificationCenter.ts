import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { getPortalNotificationLink, portalNotificationService, PortalNotification } from "../services/portal-notification.service";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";
import { useSystemNotifications } from "../../../shared/notifications/useSystemNotifications";
import {
  playAlertChime,
  shouldNotifyFromDocumentState,
  showSystemNotification,
  subscribeSystemNotificationClick,
} from "../../../shared/notifications/systemNotifications";

export interface UseNotificationCenterReturn {
  notifications: PortalNotification[];
  unreadCount: number;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  view: "inbox" | "preferences";
  setView: (view: "inbox" | "preferences") => void;
  isLoading: boolean;
  hasError: boolean;
  fetchNotifications: () => Promise<void>;
  handleMarkAsRead: (id: string, e: React.MouseEvent) => Promise<void>;
  handleOpenNotification: (n: PortalNotification) => Promise<void>;
  handleMarkAllAsRead: () => Promise<void>;
  sys: ReturnType<typeof useSystemNotifications>;
}

export function useNotificationCenter(): UseNotificationCenterReturn {
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<"inbox" | "preferences">("inbox");
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const { onNotification } = usePortalWebSocket();
  const navigate = useNavigate();
  const sys = useSystemNotifications();

  // Clique numa notificação de sistema navega pelo router (SPA, sem reload).
  useEffect(() => subscribeSystemNotificationClick((to) => navigate(to)), [navigate]);

  const fetchNotifications = async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      const [listRes, count] = await Promise.all([portalNotificationService.getList(10, 0), portalNotificationService.getUnreadCount()]);
      setNotifications(listRes.items || []);
      setUnreadCount(count || 0);
    } catch {
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  useEffect(() => {
    const unsubscribe = onNotification((payload: PortalNotification) => {
      setNotifications((prev) => [payload, ...prev].slice(0, 10));
      setUnreadCount((prev) => prev + 1);

      const hidden = shouldNotifyFromDocumentState();
      if (sys.sound && !hidden) playAlertChime();
      if (hidden && sys.enabled) {
        const to = getPortalNotificationLink(payload);
        void showSystemNotification({
          title: payload.title,
          body: payload.message || payload.content || "",
          tag: "portal:" + payload.type + ":" + payload.id,
          link: to ? to.pathname + (to.search || "") : payload.link,
          sound: sys.sound,
        });
      }
    });
    return () => unsubscribe();
  }, [onNotification, sys.enabled, sys.sound]);

  useEffect(() => {
    if (!isOpen) setView("inbox");
  }, [isOpen]);

  const handleMarkAsRead = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await portalNotificationService.markAsRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {}
  };

  const handleOpenNotification = async (n: PortalNotification) => {
    try {
      if (!n.is_read) {
        await portalNotificationService.markAsRead(n.id);
        setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } catch {}
    setIsOpen(false);
  };

  const handleMarkAllAsRead = async () => {
    try {
      await portalNotificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {}
  };

  return {
    notifications,
    unreadCount,
    isOpen,
    setIsOpen,
    view,
    setView,
    isLoading,
    hasError,
    fetchNotifications,
    handleMarkAsRead,
    handleOpenNotification,
    handleMarkAllAsRead,
    sys,
  };
}
