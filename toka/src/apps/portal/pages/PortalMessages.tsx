import { notifyApiError } from '../../../shared/services/errorToast';
import { useConfirmAction } from '../../../shared/hooks/useConfirmAction';
import { useSearchParams } from 'react-router';
import { getMediaUrl } from '../../../shared/media';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  usePortalChannels,
  type Channel,
  type PortalAttachment,
  type UIMessage,
} from '../hooks/usePortalChannels';
import { getPortalAccessToken } from '../services/portal-api';
import { withGatewayToken } from '../../../shared/services/api';
import { fetchPortalContent } from '../services/portal-content';
import { DocumentViewerDialog } from '../../../shared/components/DocumentViewerDialog';
import { PortalError } from '../components/PortalState';
import { PortalPage } from '../shell/PortalPage';
import { PortalPageHeader } from '../shell/PortalPageHeader';
import { usePortalBack } from '../shell/usePortalBack';
import {
  buildPortalMessageTimeline,
  filterPortalMessages,
  getPortalChannelName,
  getPortalChannelSubtitle,
} from './PortalMessages.presentation';
import { PortalChannelList } from '../components/messages/PortalChannelList';
import { PortalChatView } from '../components/messages/PortalChatView';
import { PortalEmptyChat } from '../components/messages/PortalEmptyChat';

export function PortalMessages() {
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedChannel = searchParams.get('channel');
  const goBack = usePortalBack('/portal');
  const {
    channels,
    activeChannel,
    setActiveChannel,
    messages,
    isLoading,
    isLoadingChannels,
    isLoadingMessages,
    channelsError,
    messagesError,
    refreshChannels,
    refreshMessages,
    sendMessage,
    retryMessage,
    uploadAttachment,
    addReaction,
    removeReaction,
    editMessage,
    deleteMessage,
    togglePinMessage,
    togglePinChannel,
    toggleMuteChannel,
    sendTyping,
    myAccountId,
    typingUsers,
    brokerInfo,
    isConnected,
  } = usePortalChannels();

  const [input, setInput] = useState('');
  const [replyTo, setReplyTo] = useState<UIMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<UIMessage | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PortalAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [channelMenuOpen, setChannelMenuOpen] = useState(false);
  const [messageMenu, setMessageMenu] = useState<UIMessage | null>(null);
  const [channelSearch, setChannelSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [showMobileChannels, setShowMobileChannels] = useState(searchParams.get('contact') === '1');
  const [viewer, setViewer] = useState<{ url: string; title: string; contentType?: string } | null>(null);
  const lastTypingAtRef = useRef(0);

  const channelName = getPortalChannelName(activeChannel, myAccountId, brokerInfo?.name);
  const channelSubtitle = getPortalChannelSubtitle(activeChannel, brokerInfo?.name);
  const pinnedCount = messages.filter((message) => message.is_pinned).length;

  const filteredChannels = useMemo(() => {
    const query = channelSearch.trim().toLocaleLowerCase('pt-BR');
    if (!query) return channels;
    return channels.filter((channel) =>
      [getPortalChannelName(channel, myAccountId, brokerInfo?.name), channel.last_message?.content]
        .filter(Boolean)
        .some((value) => String(value).toLocaleLowerCase('pt-BR').includes(query)),
    );
  }, [brokerInfo?.name, channelSearch, channels, myAccountId]);

  const visibleMessages = useMemo(
    () => filterPortalMessages(messages, messageSearch),
    [messageSearch, messages],
  );
  const timeline = useMemo(() => buildPortalMessageTimeline(visibleMessages), [visibleMessages]);

  const resolveAttachmentUrl = (attachment: PortalAttachment) => {
    let rawUrl = attachment.url || '';
    if (activeChannel && /toca-message-attachments/i.test(rawUrl)) {
      const clean = rawUrl.split('#')[0]?.split('?')[0] || rawUrl;
      const filename = clean.split('/').pop();
      if (filename) {
        rawUrl = `/api/v1/channels/${activeChannel.id}/messages/attachments/${encodeURIComponent(filename)}/download`;
      }
    }
    return withGatewayToken(rawUrl, getPortalAccessToken());
  };

  // Rolar para o fim quando chegam mensagens novas
  const messagesEndSentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const target = messagesEndSentinel.current;
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: messages.length > 1 ? 'smooth' : 'auto' });
    }
  }, [messages]);

  useEffect(() => {
    if (!requestedChannel) return;
    const target = channels.find((channel) => channel.id === requestedChannel);
    if (target && target.id !== activeChannel?.id) {
      setActiveChannel(target);
      setShowMobileChannels(false);
    }
  }, [requestedChannel, channels, setActiveChannel, activeChannel?.id]);

  useEffect(() => {
    if (requestedChannel) void refreshChannels().catch(() => {});
  }, [requestedChannel, refreshChannels]);

  useEffect(() => {
    if (searchParams.get('contact') === '1') setShowMobileChannels(true);
  }, [searchParams]);

  // Limpar estado ao trocar de canal
  useEffect(() => {
    setInput('');
    setReplyTo(null);
    setEditingMessage(null);
    setPendingAttachments([]);
    setMessageMenu(null);
    setMessageSearch('');
    setShowMessageSearch(false);
  }, [activeChannel?.id]);

  const selectChannel = (channel: Channel) => {
    setActiveChannel(channel);
    setShowMobileChannels(false);
    setSearchParams({ channel: channel.id }, { replace: true });
  };

  const handleInputChange = (value: string) => {
    setInput(value);
    if (!activeChannel || !value.trim()) return;
    const now = Date.now();
    if (now - lastTypingAtRef.current < 1500) return;
    lastTypingAtRef.current = now;
    void sendTyping(activeChannel.id);
  };

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!activeChannel || uploading) return;
    const text = input.trim();

    if (editingMessage) {
      if (!text) return;
      try {
        await editMessage(activeChannel.id, editingMessage.id, text);
        setEditingMessage(null);
        setInput('');
        toast.success('Mensagem editada.');
      } catch {
        toast.error('Não foi possível editar a mensagem.');
      }
      return;
    }

    if (!text && pendingAttachments.length === 0) return;
    const currentReply = replyTo;
    const currentAttachments = pendingAttachments;
    setInput('');
    setReplyTo(null);
    setPendingAttachments([]);
    setEmojiOpen(false);
    try {
      await sendMessage(activeChannel.id, text, currentReply, currentAttachments);
    } catch {
      toast.error('Não foi possível enviar. Use "Reenviar" na mensagem.');
    }
  };

  const handleFileSelect = async (files: FileList | null) => {
    if (!files?.length || !activeChannel) return;
    setUploading(true);
    try {
      const uploaded = await Promise.all(
        Array.from(files).map((file) => uploadAttachment(activeChannel.id, file)),
      );
      setPendingAttachments((current) => [
        ...current,
        ...uploaded.filter((attachment): attachment is PortalAttachment => Boolean(attachment?.url)),
      ]);
    } catch (error: unknown) {
      notifyApiError(error, { context: 'Anexar arquivo' });
    } finally {
      setUploading(false);
    }
  };

  const handleReaction = async (message: UIMessage, emoji: string) => {
    if (!activeChannel || message._status !== 'sent') return;
    const hasMyReaction = Boolean(
      message.reactions
        ?.find((reaction) => reaction.emoji === emoji)
        ?.user_ids.includes(myAccountId || 'me'),
    );
    try {
      if (hasMyReaction) await removeReaction(activeChannel.id, message.id, emoji);
      else await addReaction(activeChannel.id, message.id, emoji);
    } catch {
      toast.error('Não foi possível atualizar a reação.');
    } finally {
      setMessageMenu(null);
    }
  };

  const startReply = (message: UIMessage) => {
    setReplyTo(message);
    setEditingMessage(null);
    setMessageMenu(null);
  };

  const startEdit = (message: UIMessage) => {
    setEditingMessage(message);
    setReplyTo(null);
    setInput(message.content);
    setMessageMenu(null);
  };

  const copyMessage = async (message: UIMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      toast.success('Mensagem copiada.');
    } catch {
      toast.error('Não foi possível copiar a mensagem.');
    } finally {
      setMessageMenu(null);
    }
  };

  const handleDelete = (message: UIMessage) => {
    if (!activeChannel) return;
    const channelId = activeChannel.id;
    confirmAction('Apagar esta mensagem? Esta ação não pode ser desfeita.', async () => {
      try {
        await deleteMessage(channelId, message.id);
        setMessageMenu(null);
        toast.success('Mensagem apagada.');
      } catch (error) {
        toast.error('Não foi possível apagar a mensagem.');
        throw error;
      }
    }, { title: 'Apagar mensagem', confirmLabel: 'Apagar', variant: 'danger' });
  };

  const handleToggleMessagePin = async (message: UIMessage) => {
    setMessageMenu(null);
    if (!activeChannel) return;
    try {
      await togglePinMessage(activeChannel.id, message.id, !message.is_pinned);
      toast.success(message.is_pinned ? 'Mensagem desafixada.' : 'Mensagem fixada.');
    } catch {
      toast.error('Não foi possível atualizar a mensagem fixada.');
    }
  };

  const handleToggleChannelPin = async () => {
    if (!activeChannel) return;
    try {
      await togglePinChannel(activeChannel.id, !activeChannel.is_pinned);
      toast.success(activeChannel.is_pinned ? 'Conversa desafixada.' : 'Conversa fixada.');
      setChannelMenuOpen(false);
    } catch {
      toast.error('Não foi possível atualizar a conversa.');
    }
  };

  const handleToggleChannelMute = async () => {
    if (!activeChannel) return;
    try {
      await toggleMuteChannel(activeChannel.id, !activeChannel.is_muted);
      toast.success(activeChannel.is_muted ? 'Notificações ativadas.' : 'Conversa silenciada.');
      setChannelMenuOpen(false);
    } catch {
      toast.error('Não foi possível atualizar as notificações.');
    }
  };

  if (channelsError && channels.length === 0 && !isLoading) {
    return (
      <PortalPage variant="full" className="bg-muted px-5 pt-6 overflow-x-hidden">
        <PortalPageHeader title="Mensagens" className="-mx-5 px-5" />
        <PortalError title="Não foi possível carregar as conversas" onRetry={() => void refreshChannels()} />
      </PortalPage>
    );
  }

  const channelListEl = (
    <PortalChannelList
      channels={filteredChannels}
      allChannels={channels}
      activeChannel={activeChannel}
      channelSearch={channelSearch}
      onChannelSearch={setChannelSearch}
      onSelectChannel={selectChannel}
      isLoading={isLoading}
      myAccountId={myAccountId}
      brokerInfo={brokerInfo}
      isConnected={isConnected}
      onRefresh={() => void refreshChannels()}
      isLoadingChannels={isLoadingChannels}
      onMobileClose={() => setShowMobileChannels(false)}
    />
  );

  return (
    <PortalPage variant="full" width="wide" className="bg-muted md:p-4 overflow-x-hidden">
      <div className="relative flex h-full overflow-hidden bg-card md:rounded-3xl md:border md:border-border md:shadow-sm">
        {/* Painel lateral — desktop */}
        <div className="hidden md:block">{channelListEl}</div>

        {/* Painel lateral — mobile (overlay) */}
        {showMobileChannels && (
          <div className="absolute inset-0 z-50 md:hidden">
            <button
              type="button"
              className="absolute inset-0 bg-black/30"
              onClick={() => setShowMobileChannels(false)}
              aria-label="Fechar lista de conversas"
            />
            <div className="relative h-full w-[88%] max-w-sm shadow-2xl">{channelListEl}</div>
          </div>
        )}

        {/* Área principal */}
        <main className="flex min-w-0 flex-1 flex-col bg-background">
          {activeChannel ? (
            <PortalChatView
              channel={activeChannel}
              timeline={timeline}
              messages={messages}
              visibleMessages={visibleMessages}
              myAccountId={myAccountId}
              brokerInfo={brokerInfo}
              typingUsers={typingUsers}
              isLoadingMessages={isLoadingMessages}
              messagesError={messagesError}
              isConnected={isConnected}
              input={input}
              onInputChange={handleInputChange}
              onSubmit={handleSubmit}
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              editingMessage={editingMessage}
              onCancelEdit={() => { setEditingMessage(null); setInput(''); }}
              pendingAttachments={pendingAttachments}
              onRemoveAttachment={(index) => setPendingAttachments((current) => current.filter((_, i) => i !== index))}
              uploading={uploading}
              onFileSelect={handleFileSelect}
              onReaction={handleReaction}
              onStartReply={startReply}
              onStartEdit={startEdit}
              onDelete={handleDelete}
              onTogglePin={handleToggleMessagePin}
              onCopy={copyMessage}
              onRetry={(message) => retryMessage(message).catch(() => toast.error('Falha ao reenviar.'))}
              messageMenu={messageMenu}
              onMessageMenu={setMessageMenu}
              showMessageSearch={showMessageSearch}
              messageSearch={messageSearch}
              onMessageSearch={setMessageSearch}
              onToggleSearch={() => setShowMessageSearch((current) => !current)}
              pinnedCount={pinnedCount}
              channelMenuOpen={channelMenuOpen}
              onChannelMenuOpen={setChannelMenuOpen}
              onToggleChannelPin={handleToggleChannelPin}
              onToggleChannelMute={handleToggleChannelMute}
              onViewAttachment={(url, title, type) => setViewer({ url, title, contentType: type })}
              resolveAttachmentUrl={resolveAttachmentUrl}
              onGoBack={goBack}
              onShowMobileChannels={() => setShowMobileChannels(true)}
              onRefreshMessages={() => void refreshMessages()}
              channelName={channelName}
              channelSubtitle={channelSubtitle}
              emojiOpen={emojiOpen}
              onEmojiOpen={setEmojiOpen}
            />
          ) : (
            <PortalEmptyChat
              channels={channels}
              onShowChannels={() => setShowMobileChannels(true)}
              onOpenContact={() => setSearchParams({ contact: '1' }, { replace: true })}
            />
          )}
        </main>

        {channelMenuOpen && (
          <button
            type="button"
            className="fixed inset-0 z-30"
            onClick={() => setChannelMenuOpen(false)}
            aria-label="Fechar opções"
          />
        )}
      </div>

      {confirmationDialog}
      {viewer && (
        <DocumentViewerDialog
          open={Boolean(viewer)}
          onOpenChange={(open) => !open && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
          contentType={viewer.contentType}
          fetchContent={fetchPortalContent}
        />
      )}
    </PortalPage>
  );
}
