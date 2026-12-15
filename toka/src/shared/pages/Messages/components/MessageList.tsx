import { useRef } from "react";
import { MessageSquare, ArrowDown, Loader2, RefreshCw } from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import type { Message, Attachment } from "../../../services/message.service";
import { MessageBubble } from "./MessageBubble";
import { formatDateSeparator } from "../presentation";

interface MessageListProps {
  messages: Message[];
  isLoadingMessages?: boolean;
  messagesError?: boolean;
  onRetryMessages?: () => void;
  messagesWithDates: Array<{ type: "date"; date: string } | { type: "message"; msg: Message }>;
  typingUsers: Record<string, { userId: string; senderName: string; timeoutId: NodeJS.Timeout }>;
  userId: string;
  showScrollButton: boolean;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  messagesContainerRef: React.RefObject<HTMLDivElement | null>;
  handleScroll: () => void;
  scrollToBottom: () => void;
  resolveParticipantName: (id: string, name?: string) => string;
  resolveParticipantAvatar: (id: string, fallbackUrl?: string) => string | undefined;
  resolveAttachmentUrl: (att: Attachment) => string;
  openAttachment: (att: Attachment) => void;
  handleReaction: (msg: Message, emoji: string) => void;
  startReply: (msg: Message) => void;
  setContextMenu: (msg: Message) => void;
  menuOpener: React.MutableRefObject<HTMLElement | null>;
  menuFocusComposer: React.MutableRefObject<boolean>;
  longPressTarget: React.MutableRefObject<Message | null>;
  longPress: {
    onTouchStart: (event: React.TouchEvent<HTMLElement>) => void;
    onTouchMove: (event: React.TouchEvent<HTMLElement>) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => void;
  };
}

export function MessageList({
  messages,
  isLoadingMessages = false,
  messagesError = false,
  onRetryMessages,
  messagesWithDates,
  typingUsers,
  userId,
  showScrollButton,
  messagesEndRef,
  messagesContainerRef,
  handleScroll,
  scrollToBottom,
  resolveParticipantName,
  resolveParticipantAvatar,
  resolveAttachmentUrl,
  openAttachment,
  handleReaction,
  startReply,
  setContextMenu,
  menuOpener,
  menuFocusComposer,
  longPressTarget,
  longPress,
}: MessageListProps) {
  return (
    <>
      <div
        ref={messagesContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden px-2 sm:px-4 md:px-6 py-4 space-y-1.5 md:space-y-2"
        style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgb(226 232 240 / 0.3) 1px, transparent 0)", backgroundSize: "24px 24px" }}
      >
        {messages.length === 0 ? (
          isLoadingMessages ? (
            <div className="flex flex-col items-center justify-center h-full text-center gap-2 text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin text-primary-500" />
              <p className="text-xs font-medium">Carregando mensagens...</p>
            </div>
          ) : messagesError ? (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="w-16 h-16 rounded-2xl bg-status-critical-soft flex items-center justify-center mb-4">
                <MessageSquare className="w-8 h-8 text-status-critical" />
              </div>
              <h3 className="text-sm font-bold text-foreground mb-1">Não foi possível carregar as mensagens</h3>
              <p className="text-xs text-muted-foreground max-w-[240px] mb-3">A conexão foi interrompida antes de concluir o carregamento deste canal.</p>
              {onRetryMessages && (
                <button
                  type="button"
                  onClick={onRetryMessages}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-card border border-border text-foreground hover:bg-muted transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Tentar novamente
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="w-16 h-16 rounded-2xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center mb-4">
                <MessageSquare className="w-8 h-8 text-primary-400" />
              </div>
              <h3 className="text-sm font-bold text-foreground mb-1">Nenhuma mensagem ainda</h3>
              <p className="text-xs text-muted-foreground max-w-[220px]">Envie a primeira mensagem para iniciar a conversa neste canal</p>
            </div>
          )
        ) : (
          messagesWithDates.map((item, idx) => {
            if (item.type === "date") {
              return (
                <div key={`date-${idx}`} className="flex items-center justify-center py-3">
                  <span className="px-3 py-1 bg-card text-caption font-semibold text-muted-foreground rounded-full shadow-sm border border-border ">{formatDateSeparator(item.date)}</span>
                </div>
              );
            }

            const msg = item.msg;
            const isSystem = msg.content_type === "system";

            if (isSystem) {
              return (
                <div key={msg.id} className="flex justify-center py-2">
                  <span className="px-3 py-1.5 bg-muted text-caption text-muted-foreground rounded-full italic">{msg.content}</span>
                </div>
              );
            }

            return (
              <MessageBubble
                key={msg.id}
                msg={msg}
                userId={userId}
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
            );
          })
        )}
        <div ref={messagesEndRef} />

        {Object.keys(typingUsers).length > 0 && (
          <div className="flex items-center gap-2 px-3 sm:px-4 py-1">
            <div className="flex gap-1 items-center bg-card rounded-full px-3 py-1.5 shadow-sm border border-border ">
              <div className="w-1.5 h-1.5 bg-muted-foreground/40 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
              <div className="w-1.5 h-1.5 bg-muted-foreground/40 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
              <div className="w-1.5 h-1.5 bg-muted-foreground/40 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
            </div>
            <span className="text-xs text-muted-foreground font-medium">
              {Object.values(typingUsers)
                .map((u) => u.senderName)
                .join(", ")}{" "}
              {Object.keys(typingUsers).length > 1 ? "estão digitando..." : "está digitando..."}
            </span>
          </div>
        )}
      </div>

      <AnimatePresence>
        {showScrollButton && (
          <motion.button
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            onClick={scrollToBottom}
            className="absolute bottom-24 right-6 p-2.5 bg-card border border-border rounded-full shadow-lg text-muted-foreground hover:text-primary-600 transition-colors z-20"
          >
            <ArrowDown className="w-5 h-5" />
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}
