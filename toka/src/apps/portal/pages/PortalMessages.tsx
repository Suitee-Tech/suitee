import { fetchPortalContent } from '../services/portal-content';
import { DocumentViewerDialog } from '../../../shared/components/DocumentViewerDialog';
import { PortalError } from '../components/PortalState';
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { PortalChannelList } from '../components/messages/PortalChannelList';
import { PortalChatView } from '../components/messages/PortalChatView';
import { PortalEmptyChat } from '../components/messages/PortalEmptyChat';
import { usePortalMessages } from '../hooks/usePortalMessages';

export function PortalMessages() {
  const {
    channels,
    filteredChannels,
    activeChannel,
    messages,
    visibleMessages,
    timeline,
    isLoading,
    isLoadingChannels,
    isLoadingMessages,
    channelsError,
    messagesError,
    myAccountId,
    typingUsers,
    brokerInfo,
    isConnected,
    channelName,
    channelSubtitle,
    pinnedCount,
    selectChannel,
    refreshChannels,
    refreshMessages,
    retryMessage,
    input,
    replyTo,
    editingMessage,
    pendingAttachments,
    uploading,
    emojiOpen,
    setEmojiOpen,
    channelMenuOpen,
    setChannelMenuOpen,
    messageMenu,
    setMessageMenu,
    channelSearch,
    setChannelSearch,
    messageSearch,
    setMessageSearch,
    showMessageSearch,
    setShowMessageSearch,
    showMobileChannels,
    setShowMobileChannels,
    viewer,
    setViewer,
    handleInputChange,
    handleSubmit,
    handleFileSelect,
    handleReaction,
    startReply,
    startEdit,
    copyMessage,
    handleDelete,
    handleToggleMessagePin,
    handleToggleChannelPin,
    handleToggleChannelMute,
    resolveAttachmentUrl,
    cancelReply,
    cancelEdit,
    removeAttachment,
    handleRetry,
    confirmationDialog,
    goBack,
    setSearchParams,
  } = usePortalMessages();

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
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Lista de conversas"
            className="absolute inset-0 z-50 md:hidden"
          >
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
        <section aria-label="Conversa" className="flex min-w-0 flex-1 flex-col bg-background">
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
              onCancelReply={cancelReply}
              editingMessage={editingMessage}
              onCancelEdit={cancelEdit}
              pendingAttachments={pendingAttachments}
              onRemoveAttachment={removeAttachment}
              uploading={uploading}
              onFileSelect={handleFileSelect}
              onReaction={handleReaction}
              onStartReply={startReply}
              onStartEdit={startEdit}
              onDelete={handleDelete}
              onTogglePin={handleToggleMessagePin}
              onCopy={copyMessage}
              onRetry={handleRetry}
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
        </section>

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
