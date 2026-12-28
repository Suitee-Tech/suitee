import { clsx } from 'clsx';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Pin,
  PinOff,
  Search,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Button } from '../../../../shared/ui/button';
import { getMediaUrl } from '../../../../shared/media';
import {
  getPortalChannelAvatar,
  getPortalInitials,
} from '../../pages/PortalMessages.presentation';
import type { Channel } from '../../hooks/usePortalChannels';

interface PortalChatHeaderProps {
  channel: Channel;
  myAccountId: string | null;
  brokerAvatar?: string;
  channelName: string;
  channelSubtitle: string;
  isConnected: boolean;
  pinnedCount: number;
  channelMenuOpen: boolean;
  onChannelMenuOpen: (v: boolean) => void;
  onToggleChannelPin: () => void;
  onToggleChannelMute: () => void;
  showMessageSearch: boolean;
  messageSearch: string;
  onMessageSearch: (v: string) => void;
  onToggleSearch: () => void;
  visibleCount: number;
  onGoBack: () => void;
  onShowMobileChannels: () => void;
  messageSearchRef: React.RefObject<HTMLInputElement | null>;
}

export function PortalChatHeader({
  channel,
  myAccountId,
  brokerAvatar,
  channelName,
  channelSubtitle,
  isConnected,
  pinnedCount,
  channelMenuOpen,
  onChannelMenuOpen,
  onToggleChannelPin,
  onToggleChannelMute,
  showMessageSearch,
  messageSearch,
  onMessageSearch,
  onToggleSearch,
  visibleCount,
  onGoBack,
  onShowMobileChannels,
  messageSearchRef,
}: PortalChatHeaderProps) {
  return (
    <>
      <header className="relative flex min-h-[68px] items-center gap-2 border-b border-border bg-card px-2 py-2.5 md:gap-3 md:px-5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onGoBack}
          className="size-9 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
          aria-label="Voltar"
          title="Voltar"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onShowMobileChannels}
          className="size-9 shrink-0 text-muted-foreground md:hidden"
          aria-label="Ver conversas"
        >
          <Menu className="size-5" />
        </Button>
        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 font-bold text-primary-700">
          {getPortalChannelAvatar(channel, myAccountId, brokerAvatar) ? (
            <img src={getMediaUrl(getPortalChannelAvatar(channel, myAccountId, brokerAvatar)!)} alt="" className="size-full object-cover" />
          ) : getPortalInitials(channelName)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="truncate text-sm font-bold text-foreground md:text-base">{channelName}</h2>
            {channel.type === 'whatsapp' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-status-ok-soft px-1.5 py-0.5 text-caption font-semibold text-status-ok">
                <MessageCircle className="size-3 shrink-0" aria-hidden="true" />
                WhatsApp
              </span>
            )}
            {channel.is_pinned && <Pin className="size-3.5 shrink-0 text-status-warning" />}
            {channel.is_muted && <BellOff className="size-3.5 shrink-0 text-muted-foreground" />}
          </div>
          <p className="flex items-center gap-1.5 truncate text-caption text-muted-foreground">
            {isConnected ? <Wifi className="size-3 text-status-ok" /> : <WifiOff className="size-3 text-status-warning" />}
            {isConnected ? channelSubtitle : 'Reconectando em tempo real…'}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => {
            onToggleSearch();
            onChannelMenuOpen(false);
          }}
          className={clsx('size-9 text-muted-foreground', showMessageSearch && 'bg-primary-50 text-primary-600')}
          aria-label="Buscar nesta conversa"
        >
          <Search className="size-4.5" />
        </Button>
        <div className="relative">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onChannelMenuOpen(!channelMenuOpen)}
            className="size-9 text-muted-foreground"
            aria-label="Opções da conversa"
          >
            <MoreHorizontal className="size-5" />
          </Button>
          {channelMenuOpen && (
            <div className="absolute right-0 top-11 z-40 w-56 overflow-hidden rounded-2xl border border-border bg-card py-1 shadow-xl">
              <button type="button" onClick={onToggleChannelPin} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted">
                {channel.is_pinned ? <PinOff className="size-4 text-muted-foreground" /> : <Pin className="size-4 text-muted-foreground" />}
                {channel.is_pinned ? 'Desafixar conversa' : 'Fixar conversa'}
              </button>
              <button type="button" onClick={onToggleChannelMute} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted">
                {channel.is_muted ? <Bell className="size-4 text-muted-foreground" /> : <BellOff className="size-4 text-muted-foreground" />}
                {channel.is_muted ? 'Ativar notificações' : 'Silenciar conversa'}
              </button>
              <div className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
                {pinnedCount ? `${pinnedCount} mensagem${pinnedCount > 1 ? 's' : ''} fixada${pinnedCount > 1 ? 's' : ''}` : 'Nenhuma mensagem fixada'}
              </div>
            </div>
          )}
        </div>
      </header>

      {showMessageSearch && (
        <div className="border-b border-border bg-card px-3 py-2 md:px-5">
          <label className="relative block">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={messageSearchRef}
              aria-label="Buscar nesta conversa"
              value={messageSearch}
              onChange={(event) => onMessageSearch(event.target.value)}
              placeholder="Buscar nesta conversa"
              className="h-10 w-full rounded-xl border border-border bg-muted pl-9 pr-10 text-sm outline-none focus:border-primary-400 focus:ring-2 focus:ring-primary-100"
            />
            <button
              type="button"
              onClick={() => {
                onMessageSearch('');
                onToggleSearch();
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xl p-1 text-muted-foreground hover:bg-card"
              aria-label="Fechar busca"
            >
              <X className="size-4" />
            </button>
          </label>
          {messageSearch.trim() && (
            <p className="mt-1.5 px-1 text-caption text-muted-foreground">
              {visibleCount} resultado{visibleCount === 1 ? '' : 's'}
            </p>
          )}
        </div>
      )}
    </>
  );
}
