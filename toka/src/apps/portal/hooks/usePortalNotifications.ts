import { useEffect, useMemo, useState } from "react";
import {
  portalNotificationService,
  type PortalNotification,
} from "../services/portal-notification.service";

const LIMIT = 20;

export interface UsePortalNotificationsReturn {
  notifications: PortalNotification[];
  loading: boolean;
  hasError: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  unreadCount: number;
  fetchNotifications: () => Promise<void>;
  handleMarkAsRead: (id: string, e: React.MouseEvent) => Promise<void>;
  handleMarkAllAsRead: () => Promise<void>;
  loadMore: () => Promise<void>;
}

export function usePortalNotifications(): UsePortalNotificationsReturn {
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications],
  );

  const hasMore =
    total === 0
      ? notifications.length > 0 && notifications.length % LIMIT === 0
      : notifications.length < total;

  const fetchNotifications = async () => {
    setLoading(true);
    setHasError(false);
    setOffset(0);
    try {
      const listRes = await portalNotificationService.getList(LIMIT, 0);
      setNotifications(listRes.items || []);
      setTotal(listRes.total || 0);
    } catch (error: unknown) {
      setHasError(true);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (isLoadingMore) return;
    const nextOffset = offset + LIMIT;
    if (total > 0 && nextOffset >= total) return;
    setIsLoadingMore(true);
    try {
      const listRes = await portalNotificationService.getList(LIMIT, nextOffset);
      setNotifications((prev) => {
        const ids = new Set(prev.map((n) => n.id));
        const next = (listRes.items || []).filter((n) => !ids.has(n.id));
        return [...prev, ...next];
      });
      setOffset(nextOffset);
      setTotal(listRes.total || total);
    } catch (error: unknown) {
      // loadMore é "best effort" — a lista anterior permanece visível
    } finally {
      setIsLoadingMore(false);
    }
  };

  useEffect(() => {
    void fetchNotifications();
  }, []);

  const handleMarkAsRead = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = notifications.find((n) => n.id === id);
    if (!target || target.is_read) return;
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
    );
    try {
      await portalNotificationService.markAsRead(id);
    } catch {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: false } : n)),
      );
    }
  };

  const handleMarkAllAsRead = async () => {
    const previous = notifications;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await portalNotificationService.markAllAsRead();
    } catch {
      setNotifications(previous);
    }
  };

  return {
    notifications,
    loading,
    hasError,
    isLoadingMore,
    hasMore,
    unreadCount,
    fetchNotifications,
    handleMarkAsRead,
    handleMarkAllAsRead,
    loadMore,
  };
}
