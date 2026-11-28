import { Loader2, MessageSquare, Search } from 'lucide-react';
import { PortalEmpty, PortalError } from '../PortalState';
import { PortalMessageItem } from './PortalMessageItem';
import type { PortalMessageTimelineItem } from '../../pages/PortalMessages.presentation';
import type { Channel, UIMessage, PortalAttachment } from '../../hooks/usePortalChannels';

// ---------------------------------------------------------------------------
// MessageTimeline
// ---------------------------------------------------------------------------

export interface MessageTimelineProps {
  timeline: PortalMessageTimelineItem[];
  messages: UIMessage[];
  visibleMessages: UIMessage[];
  channel: Channel;
  myAccountId: string | null;
  typingUsers: Record<string, string>;
  isLoadingMessages: boolean;
  messagesError: unknown;
  onReaction: (m: UIMessage, emoji: string) => void;
  onRetry: (m: UIMessage) => void;
  onMessageMenu: (m: UIMessage | null) => void;
  onViewAttachment: (url: string, title: string, type?: string) => void;
  resolveAttachmentUrl: (a: PortalAttachment) => string;
  menuOpenerRef: React.RefObject<HTMLButtonElement | null>;
  onMenuOpenerClick: (el: HTMLButtonElement, m: UIMessage) => void;
  onRefreshMessages: () => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
}

export function MessageTimeline({
  timeline,
  messages,
  visibleMessages,
  channel,
  myAccountId,
  typingUsers,
  isLoadingMessages,
  messagesError,
  onReaction,
  onRetry,
  onMessageMenu,
  onViewAttachment,
  resolveAttachmentUrl,
  menuOpenerRef,
  onMenuOpenerClick,
  onRefreshMessages,
  messagesEndRef,
}: MessageTimelineProps) {
  return (
    <div className="flex-1 overflow-y-auto px-3 py-4 md:px-6">
      {isLoadingMessages && messages.length === 0 && (
        <div role="status" aria-label="Carregando mensagens" className="flex justify-center py-14">
          <Loader2 className="size-6 animate-spin text-primary-500" aria-hidden="true" />
        </div>
      )}

      {Boolean(messagesError) && !isLoadingMessages && (
        <PortalError
          title="Não foi possível carregar esta conversa"
          description="Atualize as mensagens para continuar."
          onRetry={() => void onRefreshMessages()}
          className="mx-auto max-w-md py-8"
        />
      )}

      {!isLoadingMessages && !messagesError && messages.length === 0 && (
        <PortalEmpty
          icon={MessageSquare}
          title="Comece a conversa"
          description="Envie uma mensagem para falar com a equipe responsável pelo seu atendimento."
          className="mx-auto mt-8 max-w-md"
        />
      )}

      {!isLoadingMessages && !messagesError && messages.length > 0 && visibleMessages.length === 0 && (
        <PortalEmpty
          icon={Search}
          title="Nenhuma mensagem encontrada"
          description="Tente buscar por outro termo ou nome de arquivo."
          className="mx-auto mt-8 max-w-md"
        />
      )}

      {!messagesError && timeline.map((item) => (
        <PortalMessageItem
          key={item.id}
          item={item}
          channel={channel}
          myAccountId={myAccountId}
          onReaction={onReaction}
          onRetry={onRetry}
          onMessageMenu={onMessageMenu}
          onViewAttachment={onViewAttachment}
          resolveAttachmentUrl={resolveAttachmentUrl}
          menuOpenerRef={menuOpenerRef}
          onMenuOpenerClick={onMenuOpenerClick}
        />
      ))}

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="min-h-[1.5rem]"
      >
        {Object.keys(typingUsers).length > 0 && (
          <div className="mb-2 flex items-center gap-2 pl-9 text-caption text-muted-foreground">
            <span className="flex gap-0.5" aria-hidden="true">
              <span className="size-1.5 animate-bounce rounded-full bg-primary-400 [animation-delay:-0.2s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-primary-400 [animation-delay:-0.1s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-primary-400" />
            </span>
            {String(Object.values(typingUsers)[0] || 'A equipe')} está digitando…
          </div>
        )}
      </div>
      <div ref={messagesEndRef} />
    </div>
  );
}
