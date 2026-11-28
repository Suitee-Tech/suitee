import { useRef } from 'react';
import { Loader2, MessageSquare, Search } from 'lucide-react';
import { PortalEmpty, PortalError } from '../PortalState';
import { PortalChatHeader } from './PortalChatHeader';
import { PortalMessageItem } from './PortalMessageItem';
import { PortalChatComposer } from './PortalChatComposer';
import type { PortalMessageTimelineItem } from '../../pages/PortalMessages.presentation';
import type { Channel, UIMessage, PortalAttachment } from '../../hooks/usePortalChannels';

// ---------------------------------------------------------------------------
// MessageTimeline
// ---------------------------------------------------------------------------

interface MessageTimelineProps {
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

function MessageTimeline({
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

// ---------------------------------------------------------------------------
// PortalChatView
// ---------------------------------------------------------------------------

interface PortalChatViewProps {
  channel: Channel;
  timeline: PortalMessageTimelineItem[];
  messages: UIMessage[];
  visibleMessages: UIMessage[];
  myAccountId: string | null;
  brokerInfo: { name?: string; avatar?: string } | null;
  typingUsers: Record<string, string>;
  isLoadingMessages: boolean;
  messagesError: unknown;
  isConnected: boolean;
  input: string;
  onInputChange: (v: string) => void;
  onSubmit: (event?: React.FormEvent) => void;
  replyTo: UIMessage | null;
  onCancelReply: () => void;
  editingMessage: UIMessage | null;
  onCancelEdit: () => void;
  pendingAttachments: PortalAttachment[];
  onRemoveAttachment: (index: number) => void;
  uploading: boolean;
  onFileSelect: (files: FileList | null) => void;
  onReaction: (message: UIMessage, emoji: string) => void;
  onStartReply: (message: UIMessage) => void;
  onStartEdit: (message: UIMessage) => void;
  onDelete: (message: UIMessage) => void;
  onTogglePin: (message: UIMessage) => void;
  onCopy: (message: UIMessage) => void;
  onRetry: (message: UIMessage) => void;
  messageMenu: UIMessage | null;
  onMessageMenu: (message: UIMessage | null) => void;
  showMessageSearch: boolean;
  messageSearch: string;
  onMessageSearch: (v: string) => void;
  onToggleSearch: () => void;
  pinnedCount: number;
  channelMenuOpen: boolean;
  onChannelMenuOpen: (v: boolean) => void;
  onToggleChannelPin: () => void;
  onToggleChannelMute: () => void;
  onViewAttachment: (url: string, title: string, type?: string) => void;
  resolveAttachmentUrl: (attachment: PortalAttachment) => string;
  onGoBack: () => void;
  onShowMobileChannels: () => void;
  onRefreshMessages: () => void;
  channelName: string;
  channelSubtitle: string;
  emojiOpen: boolean;
  onEmojiOpen: (v: boolean) => void;
}

export function PortalChatView({
  channel,
  timeline,
  messages,
  visibleMessages,
  myAccountId,
  typingUsers,
  isLoadingMessages,
  messagesError,
  isConnected,
  input,
  onInputChange,
  onSubmit,
  replyTo,
  onCancelReply,
  editingMessage,
  onCancelEdit,
  pendingAttachments,
  onRemoveAttachment,
  uploading,
  onFileSelect,
  onReaction,
  onStartReply,
  onStartEdit,
  onDelete,
  onTogglePin,
  onCopy,
  onRetry,
  messageMenu,
  onMessageMenu,
  showMessageSearch,
  messageSearch,
  onMessageSearch,
  onToggleSearch,
  pinnedCount,
  channelMenuOpen,
  onChannelMenuOpen,
  onToggleChannelPin,
  onToggleChannelMute,
  onViewAttachment,
  resolveAttachmentUrl,
  onGoBack,
  onShowMobileChannels,
  onRefreshMessages,
  channelName,
  channelSubtitle,
  emojiOpen,
  onEmojiOpen,
}: PortalChatViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const menuOpener = useRef<HTMLButtonElement | null>(null);
  const menuFocusComposer = useRef(false);
  const messageSearchRef = useRef<HTMLInputElement | null>(null);

  if (showMessageSearch && messageSearchRef.current) {
    messageSearchRef.current.focus();
  }

  const handleMenuAction = (message: UIMessage, action: (m: UIMessage) => void) => {
    menuFocusComposer.current = true;
    action(message);
  };

  const handleMenuOpenerClick = (el: HTMLButtonElement, message: UIMessage) => {
    menuOpener.current = el;
    menuFocusComposer.current = false;
    onMessageMenu(message);
  };

  return (
    <>
      <PortalChatHeader
        channel={channel}
        myAccountId={myAccountId}
        channelName={channelName}
        channelSubtitle={channelSubtitle}
        isConnected={isConnected}
        pinnedCount={pinnedCount}
        channelMenuOpen={channelMenuOpen}
        onChannelMenuOpen={onChannelMenuOpen}
        onToggleChannelPin={onToggleChannelPin}
        onToggleChannelMute={onToggleChannelMute}
        showMessageSearch={showMessageSearch}
        messageSearch={messageSearch}
        onMessageSearch={onMessageSearch}
        onToggleSearch={onToggleSearch}
        visibleCount={visibleMessages.length}
        onGoBack={onGoBack}
        onShowMobileChannels={onShowMobileChannels}
        messageSearchRef={messageSearchRef}
      />

      <MessageTimeline
        timeline={timeline}
        messages={messages}
        visibleMessages={visibleMessages}
        channel={channel}
        myAccountId={myAccountId}
        typingUsers={typingUsers}
        isLoadingMessages={isLoadingMessages}
        messagesError={messagesError}
        onReaction={onReaction}
        onRetry={onRetry}
        onMessageMenu={onMessageMenu}
        onViewAttachment={onViewAttachment}
        resolveAttachmentUrl={resolveAttachmentUrl}
        menuOpenerRef={menuOpener}
        onMenuOpenerClick={handleMenuOpenerClick}
        onRefreshMessages={onRefreshMessages}
        messagesEndRef={messagesEndRef}
      />

      <PortalChatComposer
        channel={channel}
        myAccountId={myAccountId}
        input={input}
        onInputChange={onInputChange}
        onSubmit={onSubmit}
        replyTo={replyTo}
        onCancelReply={onCancelReply}
        editingMessage={editingMessage}
        onCancelEdit={onCancelEdit}
        pendingAttachments={pendingAttachments}
        onRemoveAttachment={onRemoveAttachment}
        uploading={uploading}
        onFileSelect={onFileSelect}
        emojiOpen={emojiOpen}
        onEmojiOpen={onEmojiOpen}
        messageMenu={messageMenu}
        onMessageMenu={onMessageMenu}
        onReaction={onReaction}
        onStartReply={onStartReply}
        onStartEdit={onStartEdit}
        onDelete={onDelete}
        onTogglePin={onTogglePin}
        onCopy={onCopy}
        fileRef={fileRef}
        textareaRef={textareaRef}
        menuOpener={menuOpener}
        menuFocusComposer={menuFocusComposer}
        onMenuAction={handleMenuAction}
      />
    </>
  );
}
