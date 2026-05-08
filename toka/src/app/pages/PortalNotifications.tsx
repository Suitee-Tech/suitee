import { useEffect, useMemo, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Check, Bell } from "lucide-react";
import { Link } from "react-router";
import { getPortalNotificationLink, portalNotificationService, PortalNotification } from "../services/portal-notification.service";
import { PortalEmpty, PortalError, PortalLoading } from "../components/portal/PortalState";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { Button } from "../components/ui/button";

export function PortalNotifications() {
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const limit = 20;
  const unreadCount = useMemo(() => notifications.filter((n) => !n.is_read).length, [notifications]);
  const hasMore = total === 0 ? notifications.length > 0 && notifications.length % limit === 0 : notifications.length < total;

  const fetchNotifications = async () => {
    setLoading(true);
    setHasError(false);
    setOffset(0);
    try {
      const listRes = await portalNotificationService.getList(limit, 0);
      setNotifications(listRes.items || []);
      setTotal(listRes.total || 0);
    } catch (err) {
      console.error(err);
      setHasError(true);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (isLoadingMore) return;
    const nextOffset = offset + limit;
    if (total > 0 && nextOffset >= total) return;
    setIsLoadingMore(true);
    try {
      const listRes = await portalNotificationService.getList(limit, nextOffset);
      setNotifications((prev) => {
        const ids = new Set(prev.map((n) => n.id));
        const next = (listRes.items || []).filter((n) => !ids.has(n.id));
        return [...prev, ...next];
      });
      setOffset(nextOffset);
      setTotal(listRes.total || total);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const handleMarkAsRead = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await portalNotificationService.markAsRead(id);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await portalNotificationService.markAllAsRead();
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Notificações</h1>
        <PortalLoading rows={3} header={false} />
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Notificações</h1>
        <PortalError onRetry={fetchNotifications} />
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">Notificações</h1>
        {unreadCount > 0 && (
          <Button variant="ghost" size="sm" onClick={handleMarkAllAsRead} className="text-xs font-semibold text-emerald-600">
            Marcar todas lidas
          </Button>
        )}
      </div>

      <Tabs defaultValue="all" className="w-full">
        <TabsList className="w-full grid w-full grid-cols-2 mb-6">
          <TabsTrigger value="all">Todas</TabsTrigger>
          <TabsTrigger value="unread">
            Não lidas {unreadCount > 0 && <span className="ml-1 bg-red-500 text-white px-1.5 py-0.5 rounded-full text-[10px]">{unreadCount}</span>}
          </TabsTrigger>
        </TabsList>
        
        <TabsContent value="all" className="mt-0">
          <NotificationList notifications={notifications} onMarkAsRead={handleMarkAsRead} />
          {hasMore && (
            <div className="mt-6">
              <Button onClick={loadMore} disabled={isLoadingMore} className="w-full h-11 rounded-xl text-[14px] font-bold">
                {isLoadingMore ? "Carregando..." : "Carregar mais"}
              </Button>
            </div>
          )}
        </TabsContent>
        <TabsContent value="unread" className="mt-0">
          <NotificationList notifications={notifications.filter(n => !n.is_read)} onMarkAsRead={handleMarkAsRead} />
          {hasMore && (
            <div className="mt-6">
              <Button onClick={loadMore} disabled={isLoadingMore} className="w-full h-11 rounded-xl text-[14px] font-bold">
                {isLoadingMore ? "Carregando..." : "Carregar mais"}
              </Button>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function NotificationList({ notifications, onMarkAsRead }: { notifications: PortalNotification[], onMarkAsRead: (id: string, e: React.MouseEvent) => void }) {
  if (notifications.length === 0) {
    return (
      <PortalEmpty
        icon={Bell}
        title="Nenhuma notificação"
        description="Você não tem notificações nesta categoria."
      />
    );
  }

  return (
    <div className="space-y-3">
      {notifications.map(n => (
        <div 
          key={n.id} 
          className={`p-4 bg-white border border-slate-100 rounded-2xl shadow-sm transition-colors ${!n.is_read ? 'border-emerald-100 bg-emerald-50/20' : ''}`}
        >
          <div className="flex gap-3">
            <div className="flex-1 min-w-0">
              {(() => {
                const to = getPortalNotificationLink(n);
                const content = (
                  <>
                    <p className={`text-[15px] ${!n.is_read ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>
                      {n.title}
                    </p>
                    <p className="text-[13px] text-slate-500 mt-1">
                      {n.message}
                    </p>
                  </>
                );
                if (!to) return content;
                return (
                  <Link to={`${to.pathname}${to.search || ""}`} onClick={(e) => onMarkAsRead(n.id, e as any)} className="block">
                    {content}
                  </Link>
                );
              })()}
              <div className="flex items-center justify-between mt-3">
                <span className="text-xs font-medium text-slate-400">
                  {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: ptBR })}
                </span>
                {!n.is_read && (
                  <button 
                    onClick={(e) => onMarkAsRead(n.id, e)}
                    className="text-xs font-bold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Marcar como lida
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
