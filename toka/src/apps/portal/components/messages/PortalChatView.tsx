import { useRef } from 'react';
import { PortalChatHeader } from './PortalChatHeader';
import { PortalChatComposer } from './PortalChatComposer';
import { MessageTimeline } from './MessageTimeline';
import type { PortalMessageTimelineItem } from '../../pages/PortalMessages.presentation';
import type { Channel, UIMessage, PortalAttachment } from '../../hooks/usePortalChannels';

interface PortalChatViewProps {
  channel: Channel;
  timeline: PortalMessageTimelineItem[];
  messages: UIMessage[];
  visibleMessages: UIMessage[];
  myAccountId: string | null;
  brokerInfo: { name?: string; avatar?: string; leadId?: string; dealId?: string } | null;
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
  brokerInfo,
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
        brokerAvatar={brokerInfo?.avatar}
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
