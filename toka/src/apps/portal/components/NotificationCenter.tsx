import { useEffect, useState } from "react";
import { Bell, Check, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Popover, PopoverContent, PopoverTrigger } from "../../../shared/ui/popover";
import { Button } from "../../../shared/ui/button";
import { Badge } from "../../../shared/ui/badge";
import { getPortalNotificationLink, portalNotificationService, PortalNotification } from "../services/portal-notification.service";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";
import { SystemNotificationControls } from "../../../shared/components/SystemNotificationControls";
import { EmailPreferencesPanel } from "../../../shared/components/EmailPreferencesPanel";
import { portalEmailPrefsService } from "../services/portal-email-prefs.service";
import { useSystemNotifications } from "../../../shared/notifications/useSystemNotifications";
import {
  playAlertChime,
  shouldNotifyFromDocumentState,
  showSystemNotification,
  subscribeSystemNotificationClick,
} from "../../../shared/notifications/systemNotifications";

export function NotificationCenter() {
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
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
          tag: `portal:${payload.type}:${payload.id}`,
          link: to ? to.pathname + (to.search || "") : payload.link,
          sound: sys.sound,
        });
      }
    });
    return () => unsubscribe();
  }, [onNotification, sys.enabled, sys.sound]);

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

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={unreadCount > 0 ? `Notificações: ${unreadCount} não lidas` : "Notificações"}
          className="relative w-10 h-10 rounded-full bg-card border border-border flex items-center justify-center text-muted-foreground hover:bg-muted/50 transition-colors"
        >
          <Bell className="w-5 h-5" />
          {unreadCount > 0 && <span className="absolute top-2 right-2 w-2 h-2 bg-status-critical rounded-full border border-white" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0 overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between p-4 border-b border-border bg-muted/50">
          <h3 className="font-bold text-foreground text-title">Notificações</h3>
          {unreadCount > 0 && (
            <Badge variant="secondary" className="bg-border text-foreground/80">
              {unreadCount} novas
            </Badge>
          )}
        </div>

        <div className="max-h-[360px] overflow-y-auto">
          {isLoading ? (
            <div className="p-6 flex items-center justify-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando notificações...
            </div>
          ) : hasError ? (
            <div className="p-6 text-center">
              <p className="text-sm text-muted-foreground">Não foi possível carregar as notificações.</p>
              <Button variant="ghost" size="sm" onClick={() => void fetchNotifications()} className="mt-2 text-xs font-semibold">
                <RefreshCw className="w-3.5 h-3.5 mr-1" /> Tentar novamente
              </Button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-6 text-center text-muted-foreground text-sm">Nenhuma notificação encontrada.</div>
          ) : (
            <div className="divide-y divide-border">
              {notifications.map((n) => (
                <div key={n.id} className={`p-4 hover:bg-muted/50 transition-colors ${!n.is_read ? "bg-muted/50/50" : ""}`}>
                  <div className="flex gap-3">
                    <div className="flex-1 min-w-0">
                      {(() => {
                        const to = getPortalNotificationLink(n);
                        const content = (
                          <>
                            <p className={`text-sm ${!n.is_read ? "font-semibold text-foreground" : "text-foreground/80"}`}>{n.title}</p>
                            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{n.message}</p>
                          </>
                        );
                        if (!to) return content;
                        return (
                          <Link to={`${to.pathname}${to.search || ""}`} onClick={() => handleOpenNotification(n)} className="block">
                            {content}
                          </Link>
                        );
                      })()}
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-micro font-medium text-muted-foreground/70">
                          {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: ptBR })}
                        </span>
                        {!n.is_read && (
                          <button
                            onClick={(e) => handleMarkAsRead(n.id, e)}
                            className="text-caption font-bold text-status-ok hover:text-status-ok flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            Marcar como lida
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-3 border-t border-border bg-muted/50 flex gap-2">
          {unreadCount > 0 && (
            <Button variant="outline" size="sm" onClick={handleMarkAllAsRead} className="flex-1 text-xs">
              Lidas
            </Button>
          )}
          <Button asChild variant="default" size="sm" className="flex-1 text-xs" onClick={() => setIsOpen(false)}>
            <Link to="/portal/notificacoes">
              Ver todas <ExternalLink className="w-3 h-3 ml-1" />
            </Link>
          </Button>
        </div>

        <SystemNotificationControls
          supported={sys.supported}
          permission={sys.permission}
          enabled={sys.enabled}
          sound={sys.sound}
          onEnable={sys.enable}
          onSetEnabled={sys.setEnabled}
          onSetSound={sys.setSound}
          onTest={() => {
            void showSystemNotification({
              title: "Suitee",
              body: "Notificações do sistema ativadas com sucesso.",
              tag: "suitee:test",
              sound: sys.sound,
            });
            if (sys.sound) playAlertChime();
          }}
        />

        <EmailPreferencesPanel service={portalEmailPrefsService} />
      </PopoverContent>
    </Popover>
  );
}
