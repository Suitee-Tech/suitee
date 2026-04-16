import { useEffect, useState } from "react";
import { Bell, Check, ExternalLink } from "lucide-react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { getPortalNotificationLink, portalNotificationService, PortalNotification } from "../../services/portal-notification.service";
import { usePortalWebSocket } from "../../hooks/usePortalWebSocket";

export function NotificationCenter() {
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const { onNotification } = usePortalWebSocket();

  const fetchNotifications = async () => {
    try {
      const [listRes, count] = await Promise.all([
        portalNotificationService.getList(10, 0),
        portalNotificationService.getUnreadCount()
      ]);
      setNotifications(listRes.items || []);
      setUnreadCount(count || 0);
    } catch (err) {
      console.error("Failed to load notifications", err);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  useEffect(() => {
    const unsubscribe = onNotification((payload) => {
      setNotifications((prev) => [payload, ...prev].slice(0, 10));
      setUnreadCount((prev) => prev + 1);
    });
    return () => unsubscribe();
  }, [onNotification]);

  const handleMarkAsRead = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await portalNotificationService.markAsRead(id);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (err) {
      console.error(err);
    }
  };

  const handleOpenNotification = async (n: PortalNotification) => {
    try {
      if (!n.is_read) {
        await portalNotificationService.markAsRead(n.id);
        setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, is_read: true } : x));
        setUnreadCount(prev => Math.max(0, prev - 1));
      }
    } catch {
    }
    setIsOpen(false);
  };

  const handleMarkAllAsRead = async () => {
    try {
      await portalNotificationService.markAllAsRead();
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button className="relative w-10 h-10 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors">
          <Bell className="w-5 h-5" />
          {unreadCount > 0 && (
            <span className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full border border-white" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0 overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50">
          <h3 className="font-bold text-slate-800 text-[15px]">Notificações</h3>
          {unreadCount > 0 && (
            <Badge variant="secondary" className="bg-slate-200 text-slate-700">
              {unreadCount} novas
            </Badge>
          )}
        </div>
        
        <div className="max-h-[360px] overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="p-6 text-center text-slate-500 text-sm">
              Nenhuma notificação encontrada.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div key={n.id} className={`p-4 hover:bg-slate-50 transition-colors ${!n.is_read ? 'bg-slate-50/50' : ''}`}>
                  <div className="flex gap-3">
                    <div className="flex-1 min-w-0">
                      {(() => {
                        const to = getPortalNotificationLink(n);
                        const content = (
                          <>
                            <p className={`text-sm ${!n.is_read ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
                              {n.title}
                            </p>
                            <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                              {n.message}
                            </p>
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
                        <span className="text-[10px] font-medium text-slate-400">
                          {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: ptBR })}
                        </span>
                        {!n.is_read && (
                          <button 
                            onClick={(e) => handleMarkAsRead(n.id, e)}
                            className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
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
        
        <div className="p-3 border-t border-slate-100 bg-slate-50 flex gap-2">
          {unreadCount > 0 && (
            <Button 
              variant="outline" 
              size="sm" 
              onClick={handleMarkAllAsRead}
              className="flex-1 text-xs"
            >
              Lidas
            </Button>
          )}
          <Button 
            asChild
            variant="default" 
            size="sm" 
            className="flex-1 text-xs"
            onClick={() => setIsOpen(false)}
          >
            <Link to="/portal/notificacoes">
              Ver todas <ExternalLink className="w-3 h-3 ml-1" />
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
