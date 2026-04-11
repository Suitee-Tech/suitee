import { useState, useEffect, useCallback } from "react";
import { Bell, CheckCheck, CircleAlert, CircleUser, Info } from "lucide-react";
import { clsx } from "clsx";
import { useNavigate } from "react-router";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { notificationService, InAppNotification } from "../services/notification.service";
import { useWebSocket } from "../hooks/useWebSocket";
import { useAuth } from "../context/AuthContext";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

import { toast } from "sonner";

import { getWsUrl, getAccessToken } from "../services/api";

export function NotificationBell() {
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();

  const { setMessageHandler } = useWebSocket(getWsUrl(), getAccessToken());

  const fetchInitialData = useCallback(async () => {
    try {
      const [countRes, listRes] = await Promise.all([
        notificationService.getUnreadCount(),
        notificationService.getList(10, 0),
      ]);
      setUnreadCount(countRes.data.count);
      setNotifications(listRes.data || []);
    } catch (err) {
      console.error("Failed to fetch notifications", err);
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchInitialData();
    }
  }, [user, fetchInitialData]);

  useEffect(() => {
    setMessageHandler((event) => {
      if (event.type === "inapp_notification") {
        const newNotif = event.payload as InAppNotification;
        setNotifications((prev) => [newNotif, ...prev]);
        setUnreadCount((prev) => prev + 1);

        // Play sound conditionally (e.g., if urgent or important)
        if (newNotif.priority === "urgent" || newNotif.priority === "important" || newNotif.type === "chat_message" || newNotif.type === "lead_assigned") {
          try {
            const audio = new Audio("/notification.mp3"); // Ensure this file exists in public/ or just don't fail
            audio.play().catch(() => {});
          } catch (e) {}
        }

        // Show a visual toast for new lead assignments
        if (newNotif.type === "lead_assigned") {
          toast.success(newNotif.title, {
            description: newNotif.content,
            action: {
              label: "Ver Lead",
              onClick: () => navigate(newNotif.link || "/leads"),
            },
          });
        }
      }
    });
  }, [setMessageHandler]);

  const handleMarkAsRead = async (id: string) => {
    try {
      await notificationService.markAsRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error(err);
    }
  };

  const handleNotificationClick = (notif: InAppNotification) => {
    if (!notif.is_read) {
      handleMarkAsRead(notif.id);
    }
    setIsOpen(false);

    if (notif.type === "chat_message" && notif.data?.channel_id) {
      navigate(`/mensagens?channel=${notif.data.channel_id}`);
    } else if (notif.link) {
      navigate(notif.link);
    }
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "urgent":
        return "text-destructive";
      case "important":
        return "text-warning";
      default:
        return "text-muted-foreground";
    }
  };

  const getIcon = (type: string, priority: string) => {
    if (type === "chat_message") return <CircleUser className="w-5 h-5 text-primary" />;
    if (type === "lead_assigned") return <CircleAlert className={`w-5 h-5 ${getPriorityColor(priority)}`} />;
    return <Info className="w-5 h-5 text-muted-foreground" />;
  };

  const [filter, setFilter] = useState<"all" | "unread">("unread");

  const filteredNotifications = notifications.filter((n) => {
    if (filter === "unread" && n.is_read) return false;
    return true;
  });

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button
          className={clsx(
            "relative p-2 rounded-full transition-colors",
            "text-muted-foreground hover:bg-muted"
          )}
        >
          <Bell className="w-5 h-5" />
          {unreadCount > 0 && (
            <span className="absolute top-1 right-1 flex items-center justify-center w-4 h-4 bg-destructive text-[10px] text-destructive-foreground font-bold rounded-full border-2 border-background">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[calc(100vw-2rem)] sm:w-80 p-0 max-w-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 sm:p-4 border-b gap-3 sm:gap-0">
          <h4 className="font-semibold text-sm">Notificações</h4>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            <Button
              variant="ghost"
              size="sm"
              className={clsx("text-xs h-auto py-1 px-2 shrink-0", filter === "all" ? "bg-muted" : "")}
              onClick={() => setFilter("all")}
            >
              Todas
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={clsx("text-xs h-auto py-1 px-2 shrink-0", filter === "unread" ? "bg-muted" : "")}
              onClick={() => setFilter("unread")}
            >
              Não lidas
            </Button>
            {unreadCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs h-auto py-1 px-2 text-primary shrink-0"
                onClick={handleMarkAllAsRead}
              >
                <CheckCheck className="w-4 h-4 mr-1" />
                <span className="hidden sm:inline">Marcar lidas</span>
                <span className="sm:hidden">Lidas</span>
              </Button>
            )}
          </div>
        </div>
        <ScrollArea className="h-96">
          {filteredNotifications.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              Nenhuma notificação encontrada.
            </div>
          ) : (
            <div className="flex flex-col divide-y">
              {filteredNotifications.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => handleNotificationClick(notif)}
                  className={clsx(
                    "p-4 flex gap-3 cursor-pointer hover:bg-muted/50 transition-colors",
                    !notif.is_read && "bg-primary/5"
                  )}
                >
                  <div className="shrink-0 mt-1">{getIcon(notif.type, notif.priority)}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={clsx(
                          "text-sm font-medium truncate",
                          !notif.is_read ? "text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {notif.title}
                      </p>
                      <span className="text-[10px] text-muted-foreground shrink-0 whitespace-nowrap">
                        {formatDistanceToNow(new Date(notif.created_at), {
                          addSuffix: true,
                          locale: ptBR,
                        })}
                      </span>
                    </div>
                    <p
                      className={clsx(
                        "text-xs mt-1 line-clamp-2",
                        !notif.is_read ? "text-muted-foreground" : "text-muted-foreground/70"
                      )}
                    >
                      {notif.content}
                    </p>
                    {notif.priority === "urgent" && (
                      <Badge variant="destructive" className="mt-2 text-[10px] px-1 py-0 h-4">
                        Urgente
                      </Badge>
                    )}
                  </div>
                  {!notif.is_read && (
                    <div className="w-2 h-2 rounded-full bg-primary shrink-0 mt-2" />
                  )}
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
        <div className="p-2 border-t flex items-center justify-between">
          <Button variant="ghost" className="text-xs" onClick={() => {
            setIsOpen(false);
            navigate('/notificacoes');
          }}>
            Ver todas as notificações
          </Button>
          <Button variant="ghost" className="text-xs" onClick={() => setIsOpen(false)}>
            Fechar
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
