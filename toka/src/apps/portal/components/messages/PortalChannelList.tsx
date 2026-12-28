import { clsx } from 'clsx';
import { BellOff, Loader2, MessageSquare, Pin, RefreshCw, Search, X } from 'lucide-react';
import { Button } from '../../../../shared/ui/button';
import { PortalEmpty } from '../PortalState';
import { PortalContactAvatar, PortalContactChooser } from '../PortalContactChooser';
import { usePortalContact } from '../../hooks/usePortalContact';
import {
  formatPortalConversationTime,
  getPortalChannelAvatar,
  getPortalChannelName,
  getPortalChannelSubtitle,
} from '../../pages/PortalMessages.presentation';
import type { Channel } from '../../hooks/usePortalChannels';

interface PortalChannelListProps {
  channels: Channel[];
  allChannels: Channel[];
  activeChannel: Channel | null;
  channelSearch: string;
  onChannelSearch: (v: string) => void;
  onSelectChannel: (c: Channel) => void;
  isLoading: boolean;
  myAccountId: string | null;
  brokerInfo: { name?: string; avatar?: string; leadId?: string; dealId?: string } | null;
  isConnected: boolean;
  onRefresh: () => void;
  isLoadingChannels: boolean;
  onMobileClose: () => void;
}

export function PortalChannelList({
  channels,
  allChannels,
  activeChannel,
  channelSearch,
  onChannelSearch,
  onSelectChannel,
  myAccountId,
  brokerInfo,
  onRefresh,
  isLoadingChannels,
  onMobileClose,
}: PortalChannelListProps) {
  const { openContact, opening } = usePortalContact();
  const hasDirectChannel = allChannels.some((channel) => channel.type === 'direct');
  const query = channelSearch.trim().toLocaleLowerCase('pt-BR');
  const showBrokerStarter = Boolean(
    (brokerInfo?.leadId || brokerInfo?.dealId) &&
      brokerInfo?.name &&
      !hasDirectChannel &&
      (!query ||
        [brokerInfo.name, 'corretor', 'iniciar conversa']
          .some((value) => value.toLocaleLowerCase('pt-BR').includes(query))),
  );

  const handleStartBrokerChat = async () => {
    if (!brokerInfo?.leadId && !brokerInfo?.dealId) return;
    if (await openContact({ leadId: brokerInfo.leadId, dealId: brokerInfo.dealId, preferDirect: true })) {
      onMobileClose();
    }
  };
  return (
    <aside className="flex h-full w-full flex-col border-r border-border bg-card md:w-[320px] md:flex-none">
      <div className="border-b border-border px-4 pb-4 pt-5 md:pt-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-micro font-bold uppercase tracking-[0.12em] text-primary-600">Portal do cliente</p>
            <h1 className="text-title-lg font-bold text-foreground">Mensagens</h1>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            disabled={isLoadingChannels}
            className="size-9 text-muted-foreground"
            aria-label="Atualizar conversas"
          >
            <RefreshCw className={clsx('size-4', isLoadingChannels && 'animate-spin')} />
          </Button>
        </div>
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={channelSearch}
            onChange={(event) => onChannelSearch(event.target.value)}
            placeholder="Buscar conversas"
            className="h-10 w-full rounded-xl border border-border bg-muted pl-9 pr-9 text-sm outline-none transition focus:border-primary-400 focus:ring-2 focus:ring-primary-100"
          />
          {channelSearch && (
            <button
              type="button"
              onClick={() => onChannelSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xl p-1 text-muted-foreground hover:bg-card"
              aria-label="Limpar busca"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
      </div>

      <div className="flex-1 overflow-y-auto">
        <PortalContactChooser onOpened={onMobileClose} />
        {showBrokerStarter && brokerInfo?.name && (
          <button
            type="button"
            disabled={opening}
            onClick={() => void handleStartBrokerChat()}
            className="flex w-full items-center gap-3 border-b border-border/70 px-4 py-3.5 text-left transition hover:bg-muted/70 disabled:opacity-60"
          >
            <PortalContactAvatar src={brokerInfo.avatar} name={brokerInfo.name} sizeClass="size-11" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-foreground">{brokerInfo.name}</span>
                {opening ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-primary-600" aria-hidden="true" />
                ) : (
                  <span className="shrink-0 rounded-full bg-primary-50 px-2 py-0.5 text-micro font-semibold text-primary-700">
                    Iniciar
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                Seu corretor · Iniciar conversa direta
              </p>
            </div>
          </button>
        )}
        {isLoadingChannels && allChannels.length === 0 ? (
          <div role="status" aria-label="Carregando conversas" className="flex justify-center py-16">
            <Loader2 className="size-6 animate-spin text-primary-500" aria-hidden="true" />
          </div>
        ) : channels.length === 0 && !showBrokerStarter && channelSearch ? (
          <PortalEmpty
            icon={MessageSquare}
            title="Nenhuma conversa encontrada"
            description="Tente buscar por outro termo."
            className="border-0 py-14 shadow-none"
          />
        ) : channels.length === 0 ? null : (
          channels.map((channel) => {
            const name = getPortalChannelName(channel, myAccountId, brokerInfo?.name);
            const avatar = getPortalChannelAvatar(channel, myAccountId, brokerInfo?.avatar);
            const isActive = activeChannel?.id === channel.id;
            const unreadCount = channel.unread_count || 0;
            return (
              <button
                key={channel.id}
                type="button"
                onClick={() => onSelectChannel(channel)}
                className={clsx(
                  'flex w-full items-start gap-3 border-b border-border/70 px-4 py-3.5 text-left transition',
                  isActive ? 'bg-primary-50/80' : 'hover:bg-muted/70',
                )}
              >
                <div className="relative mt-0.5 shrink-0">
                  <PortalContactAvatar src={avatar} name={name} sizeClass="size-11" />
                  {channel.is_pinned && (
                    <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-status-warning text-white">
                      <Pin className="size-2.5" />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={clsx('truncate text-sm text-foreground', unreadCount ? 'font-bold' : 'font-semibold')}>{name}</span>
                    <span className={clsx('shrink-0 text-micro', unreadCount ? 'font-bold text-primary-600' : 'text-muted-foreground')}>
                      {formatPortalConversationTime(channel.last_message?.sent_at || channel.updated_at)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    {channel.is_muted && <BellOff className="size-3 shrink-0 text-muted-foreground" />}
                    <span className={clsx('line-clamp-1 flex-1 text-xs', unreadCount ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                      {channel.last_message?.content || getPortalChannelSubtitle(channel, brokerInfo?.name)}
                    </span>
                    {unreadCount > 0 && (
                      <span className="flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-micro font-bold text-primary-foreground">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
