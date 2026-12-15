import { useConfirmAction } from "../hooks/useConfirmAction";
import { useLongPress } from "../hooks/useLongPress";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { MessageSquare, Plus } from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { type Message, type Attachment, type MessageTemplate } from "../services/message.service";
import { toast } from "sonner";
import { messageService } from "../services/message.service";
import { DocumentViewerDialog } from "../components/DocumentViewerDialog";
import { Button } from "../ui/button";

import { ChannelSidebar } from "./Messages/ChannelSidebar";
import { MetricsPanel, SearchResultsPanel } from "./Messages/StatusPanels";
import { ChatHeader } from "./Messages/components/ChatHeader";
import { MessageList } from "./Messages/components/MessageList";
import { MessageInput } from "./Messages/components/MessageInput";
import { ChannelDetailsPanel } from "./Messages/components/ChannelDetailsPanel";
import { MessageContextMenu } from "./Messages/components/MessageContextMenu";
import { useMessages } from "./Messages/useMessages";

export function Messages() {
  const {
    confirmationDialog,
    userId,
    channels,
    filteredChannels,
    activeChannel,
    activeChannelId,
    setActiveChannelId,
    handleSelectChannel,
    channelFilter,
    setChannelFilter,
    channelSearch,
    setChannelSearch,
    channelTypeCounts,
    totalUnread,
    isCreating,
    setIsCreating,
    newChannelName,
    setNewChannelName,
    newChannelDescription,
    setNewChannelDescription,
    newChannelType,
    setNewChannelType,
    newExternalPhone,
    setNewExternalPhone,
    handleCreateChannel,
    isLoading,
    fetchMessages,
    messages,
    isLoadingMessages,
    messagesError,
    isSending,
    messageText,
    setMessageText,
    replyTo,
    setReplyTo,
    editingMessage,
    setEditingMessage,
    messageSearch,
    setMessageSearch,
    isSearchingMessages,
    searchResults,
    setSearchResults,
    hasSearched,
    setHasSearched,
    handleSendMessage,
    handleEditMessage,
    handleDeleteMessage,
    handleSearchMessages,
    handleTogglePin,
    handleReaction,
    resolveParticipantName,
    resolveParticipantAvatar,
    resolveChannelName,
    channelDisplayName,
    activeChannelAvatar,
    typingUsers,
    participantSearch,
    setParticipantSearch,
    participantResults,
    setParticipantResults,
    isSearchingParticipants,
    handleAddParticipant,
    handleRemoveParticipant,
    handleTogglePinChannel,
    handleToggleMuteChannel,
    handleArchiveChannel,
    handleCloseChannel,
    isUploading,
    attachments,
    setAttachments,
    resolveAttachmentUrl,
    templates,
    metrics,
    showMetrics,
    setShowMetrics,
    onChannelLoadedRef,
  } = useMessages();

  // ─── Estado local de UI ───────────────────────────────────────────────────
  const [showDetails, setShowDetails] = useState(false);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const participantSearchRef = useRef<HTMLInputElement>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [contextMenu, setContextMenu] = useState<Message | null>(null);
  const menuOpener = useRef<HTMLElement | null>(null);
  const menuFocusComposer = useRef(false);
  const longPressTarget = useRef<Message | null>(null);
  const longPress = useLongPress(() => {
    if (!longPressTarget.current) return;
    menuOpener.current = null;
    menuFocusComposer.current = false;
    setContextMenu(longPressTarget.current);
  });
  const [viewer, setViewer] = useState<{
    url: string;
    title?: string;
    contentType?: string | null;
  } | null>(null);

  const [autocomplete, setAutocomplete] = useState<{
    type: "mention" | "hashtag" | "command" | null;
    query: string;
    position: number;
    results: Array<{ id: string; name: string; desc?: string }>;
  }>({ type: null, query: "", position: 0, results: [] });

  const [emojiCategory, setEmojiCategory] = useState(0);
  const [isAddingParticipant, setIsAddingParticipant] = useState(false);

  // ─── Refs de DOM ──────────────────────────────────────────────────────────
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Registra callback de scroll pós-carregamento de canal
  useEffect(() => {
    onChannelLoadedRef.current = () => {
      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
    };
  }, [onChannelLoadedRef]);

  // ─── Efeitos de UI locais ─────────────────────────────────────────────────
  useEffect(() => {
    if (isAddingParticipant) participantSearchRef.current?.focus();
  }, [isAddingParticipant]);

  useEffect(() => {
    if (!showScrollButton) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, showScrollButton]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!emojiPickerRef.current?.contains(event.target as Node)) setShowEmojiPicker(false);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height =
        Math.min(textareaRef.current.scrollHeight, 160) + "px";
    }
  }, [messageText]);

  // ─── Autocomplete ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!messageText) {
      setAutocomplete({ type: null, query: "", position: 0, results: [] });
      return;
    }

    const cursorPosition = textareaRef.current?.selectionStart || messageText.length;
    const textBeforeCursor = messageText.slice(0, cursorPosition);

    const mentionMatch = textBeforeCursor.match(/(?:^|\s)@(\w*)$/);
    const hashtagMatch = textBeforeCursor.match(/(?:^|\s)#(\w*)$/);
    const commandMatch = textBeforeCursor.match(/^(\/\w*)$/);

    let type: "mention" | "hashtag" | "command" | null = null;
    let query = "";

    if (commandMatch) {
      type = "command";
      query = commandMatch[1];
    } else if (mentionMatch) {
      type = "mention";
      query = mentionMatch[1];
    } else if (hashtagMatch) {
      type = "hashtag";
      query = hashtagMatch[1];
    }

    if (type) {
      const fetchAutocomplete = async () => {
        try {
          let results: Array<{ id: string; name: string; desc?: string }> = [];
          if (type === "command") {
            results = [
              { id: "/encerrar", name: "/encerrar", desc: "Encerra o canal" },
              { id: "/arquivar", name: "/arquivar", desc: "Arquiva o canal" },
              { id: "/ping", name: "/ping", desc: "Testa conexão" },
            ].filter((c) => c.name.startsWith(query));
          } else if (type === "mention") {
            results = [
              { id: "1", name: "João Corretor" },
              { id: "2", name: "Maria Silva" },
              { id: "3", name: "Carlos Admin" },
            ].filter((u) => u.name.toLowerCase().includes(query.toLowerCase()));
          } else if (type === "hashtag") {
            results = [
              { id: "1", name: "urgente" },
              { id: "2", name: "contrato" },
              { id: "3", name: "proposta" },
            ].filter((h) => h.name.toLowerCase().includes(query.toLowerCase()));
          }
          setAutocomplete({ type, query, position: cursorPosition, results });
        } catch {}
      };
      fetchAutocomplete();
    } else {
      setAutocomplete({ type: null, query: "", position: 0, results: [] });
    }
  }, [messageText]);

  const handleAutocompleteSelect = (selectedId: string, selectedName: string) => {
    const { type, query } = autocomplete;
    if (!type) return;

    const cursorPosition = textareaRef.current?.selectionStart || messageText.length;
    const textBeforeCursor = messageText.slice(0, cursorPosition);
    const textAfterCursor = messageText.slice(cursorPosition);

    let replacement = "";
    let matchLength = 0;

    if (type === "command") {
      replacement = selectedName + " ";
      matchLength = query.length;
    } else if (type === "mention") {
      replacement = "@" + selectedName.replace(/\s+/g, "_") + " ";
      matchLength = query.length + 1;
    } else if (type === "hashtag") {
      replacement = "#" + selectedName + " ";
      matchLength = query.length + 1;
    }

    const newTextBeforeCursor = textBeforeCursor.slice(0, -matchLength) + replacement;
    const newText = newTextBeforeCursor + textAfterCursor;

    setMessageText(newText);
    setAutocomplete({ type: null, query: "", position: 0, results: [] });

    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const newCursorPos = newTextBeforeCursor.length;
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
      }
    }, 0);
  };

  // ─── Helpers de scroll / scoll button ────────────────────────────────────
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    setShowScrollButton(false);
  }, []);

  const handleScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const isNearBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight < 150;
    setShowScrollButton(!isNearBottom);
  };

  // ─── Attachment helpers (UI) ──────────────────────────────────────────────
  const openAttachment = useCallback(
    (att: Attachment) => {
      setViewer({ url: resolveAttachmentUrl(att), title: att.name, contentType: att.type || null });
    },
    [resolveAttachmentUrl],
  );

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setAttachments((prev) => [...prev, ...Array.from(e.target.files!)]);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    handleFileSelect(e);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  // ─── Template handler (UI) ────────────────────────────────────────────────
  const handleTemplateSelect = (template: MessageTemplate) => {
    setMessageText(template.content);
    setShowTemplates(false);
    textareaRef.current?.focus();
  };

  // ─── Typing ───────────────────────────────────────────────────────────────
  const handleTyping = () => {
    if (!activeChannelId) return;
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    messageService.sendTyping(activeChannelId);
    typingTimeoutRef.current = setTimeout(() => {
      typingTimeoutRef.current = null;
    }, 3000);
  };

  // ─── Context menu actions ─────────────────────────────────────────────────
  const startReply = (msg: Message) => {
    menuFocusComposer.current = true;
    setReplyTo(msg);
    setEditingMessage(null);
    setContextMenu(null);
    textareaRef.current?.focus();
  };

  const startEdit = (msg: Message) => {
    menuFocusComposer.current = true;
    setEditingMessage(msg);
    setMessageText(msg.content);
    setReplyTo(null);
    setContextMenu(null);
    textareaRef.current?.focus();
  };

  const copyMessage = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      toast.success("Mensagem copiada.");
      setContextMenu(null);
    } catch {
      toast.error("Não foi possível copiar a mensagem.");
    }
  };

  // ─── messagesWithDates (derivado local) ──────────────────────────────────
  const messagesWithDates = useMemo(() => {
    const result: Array<{ type: "date"; date: string } | { type: "message"; msg: Message }> = [];
    let lastDate = "";
    for (const msg of messages) {
      const date = new Date(msg.sent_at).toDateString();
      if (date !== lastDate) {
        result.push({ type: "date", date: msg.sent_at });
        lastDate = date;
      }
      result.push({ type: "message", msg });
    }
    return result;
  }, [messages]);

  // ─── Wrappers para funções do hook que precisam de estado local ───────────
  const onSendMessage = () => handleSendMessage(scrollToBottom);
  const onDeleteMessage = (msg: Message) => handleDeleteMessage(msg, setContextMenu);
  const onArchiveChannel = () => handleArchiveChannel(setShowDetails);
  const onCloseChannel = () => handleCloseChannel(setShowDetails);

  return (
    <div className="flex h-full bg-card overflow-hidden relative">
      <ChannelSidebar
        activeChannelId={activeChannelId}
        showMetrics={showMetrics}
        setShowMetrics={setShowMetrics}
        isCreating={isCreating}
        setIsCreating={setIsCreating}
        totalUnread={totalUnread}
        channelSearch={channelSearch}
        setChannelSearch={setChannelSearch}
        messageSearch={messageSearch}
        setMessageSearch={setMessageSearch}
        handleSearchMessages={handleSearchMessages}
        isSearchingMessages={isSearchingMessages}
        searchResults={searchResults}
        setSearchResults={setSearchResults}
        hasSearched={hasSearched}
        setHasSearched={setHasSearched}
        channelTypeCounts={channelTypeCounts}
        channelFilter={channelFilter}
        setChannelFilter={setChannelFilter}
        newChannelName={newChannelName}
        setNewChannelName={setNewChannelName}
        newChannelDescription={newChannelDescription}
        setNewChannelDescription={setNewChannelDescription}
        newChannelType={newChannelType}
        setNewChannelType={setNewChannelType}
        newExternalPhone={newExternalPhone}
        setNewExternalPhone={setNewExternalPhone}
        handleCreateChannel={handleCreateChannel}
        isLoading={isLoading}
        channels={channels}
        filteredChannels={filteredChannels}
        handleSelectChannel={handleSelectChannel}
        resolveParticipantAvatar={resolveParticipantAvatar}
        resolveParticipantName={resolveParticipantName}
        resolveChannelName={resolveChannelName}
        userId={userId}
      />
      {showMetrics ? (
        <MetricsPanel metrics={metrics} onClose={() => setShowMetrics(false)} />
      ) : hasSearched && messageSearch.trim() ? (
        <SearchResultsPanel
          messageSearch={messageSearch}
          setMessageSearch={setMessageSearch}
          searchResults={searchResults}
          setSearchResults={setSearchResults}
          setHasSearched={setHasSearched}
          isSearchingMessages={isSearchingMessages}
          handleSelectChannel={handleSelectChannel}
          resolveParticipantName={resolveParticipantName}
        />
      ) : activeChannel ? (
        <div className="flex-1 flex flex-col min-w-0 bg-muted h-full relative">
          <ChatHeader
            activeChannel={activeChannel}
            channelDisplayName={channelDisplayName}
            activeChannelAvatar={activeChannelAvatar}
            showDetails={showDetails}
            setShowDetails={setShowDetails}
            setActiveChannelId={setActiveChannelId}
            isAddingParticipant={isAddingParticipant}
            setIsAddingParticipant={setIsAddingParticipant}
            participantSearch={participantSearch}
            setParticipantSearch={setParticipantSearch}
            participantResults={participantResults}
            isSearchingParticipants={isSearchingParticipants}
            participantSearchRef={participantSearchRef}
            handleAddParticipant={handleAddParticipant}
            resolveParticipantAvatar={resolveParticipantAvatar}
            setParticipantResults={setParticipantResults}
          />

          <MessageList
            messages={messages}
            isLoadingMessages={isLoadingMessages}
            messagesError={messagesError}
            onRetryMessages={activeChannel ? () => void fetchMessages(activeChannel.id) : undefined}
            messagesWithDates={messagesWithDates}
            typingUsers={typingUsers}
            userId={userId}
            showScrollButton={showScrollButton}
            messagesEndRef={messagesEndRef}
            messagesContainerRef={messagesContainerRef}
            handleScroll={handleScroll}
            scrollToBottom={scrollToBottom}
            resolveParticipantName={resolveParticipantName}
            resolveParticipantAvatar={resolveParticipantAvatar}
            resolveAttachmentUrl={resolveAttachmentUrl}
            openAttachment={openAttachment}
            handleReaction={handleReaction}
            startReply={startReply}
            setContextMenu={setContextMenu}
            menuOpener={menuOpener}
            menuFocusComposer={menuFocusComposer}
            longPressTarget={longPressTarget}
            longPress={longPress}
          />

          <MessageInput
            activeChannel={activeChannel}
            messageText={messageText}
            setMessageText={setMessageText}
            replyTo={replyTo}
            setReplyTo={setReplyTo}
            editingMessage={editingMessage}
            setEditingMessage={setEditingMessage}
            attachments={attachments}
            removeAttachment={removeAttachment}
            isSending={isSending}
            showTemplates={showTemplates}
            setShowTemplates={setShowTemplates}
            templates={templates}
            handleTemplateSelect={handleTemplateSelect}
            showEmojiPicker={showEmojiPicker}
            setShowEmojiPicker={setShowEmojiPicker}
            emojiCategory={emojiCategory}
            setEmojiCategory={setEmojiCategory}
            autocomplete={autocomplete}
            handleAutocompleteSelect={handleAutocompleteSelect}
            handleTyping={handleTyping}
            handleSendMessage={onSendMessage}
            handleEditMessage={handleEditMessage}
            handleFileUpload={handleFileUpload}
            textareaRef={textareaRef}
            fileInputRef={fileInputRef}
            emojiPickerRef={emojiPickerRef}
          />
        </div>
      ) : (
        <div className="hidden md:flex flex-1 items-center justify-center bg-muted ">
          <div className="text-center max-w-sm">
            <div className="w-20 h-20 rounded-3xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center mx-auto mb-5">
              <MessageSquare className="w-10 h-10 text-primary-400" />
            </div>
            <h2 className="text-lg font-bold text-foreground dark:text-white mb-2">Central de Mensagens</h2>
            <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
              Canal de comunicação para transações imobiliárias. Conecte-se com leads, clientes, proprietários, corretores e parceiros.
            </p>
            <Button onClick={() => setIsCreating(true)}>
              <Plus className="w-4 h-4" /> Iniciar Conversa
            </Button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {activeChannel && showDetails && (
          <ChannelDetailsPanel
            activeChannel={activeChannel}
            channelDisplayName={channelDisplayName}
            activeChannelAvatar={activeChannelAvatar}
            userId={userId}
            showDetails={showDetails}
            setShowDetails={setShowDetails}
            resolveParticipantName={resolveParticipantName}
            resolveParticipantAvatar={resolveParticipantAvatar}
            handleToggleMuteChannel={handleToggleMuteChannel}
            handleTogglePinChannel={handleTogglePinChannel}
            handleArchiveChannel={onArchiveChannel}
            handleRemoveParticipant={handleRemoveParticipant}
            handleCloseChannel={onCloseChannel}
          />
        )}
      </AnimatePresence>

      {contextMenu && (
        <MessageContextMenu
          contextMenu={contextMenu}
          userId={userId}
          textareaRef={textareaRef}
          menuOpener={menuOpener}
          menuFocusComposer={menuFocusComposer}
          onClose={() => setContextMenu(null)}
          onReply={startReply}
          onCopy={copyMessage}
          onTogglePin={handleTogglePin}
          onEdit={startEdit}
          onDelete={onDeleteMessage}
          onReaction={handleReaction}
        />
      )}

      {confirmationDialog}
      {viewer && (
        <DocumentViewerDialog
          open={!!viewer}
          onOpenChange={(o) => !o && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
          contentType={viewer.contentType}
        />
      )}
    </div>
  );
}
