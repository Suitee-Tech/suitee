import {
  Reply,
  Pin,
  MoreHorizontal,
  Check,
  CheckCheck,
  File as FileIcon,
  AlertTriangle,
} from "lucide-react";
import { clsx } from "clsx";
import type { Message, Attachment } from "../../../services/message.service";
import { getMediaUrl } from "../../../media";
import { fetchPrivateContent } from "../../../services/api";
import { PrivateAttachmentImage } from "../../../components/PrivateAttachmentImage";
import { Avatar, AvatarImage, AvatarFallback } from "../../../ui/avatar";
import { QUICK_REACTIONS, avatarColor, formatMessageTime, formatFileSize, getInitials } from "../presentation";

interface MessageBubbleProps {
  msg: Message;
  userId: string;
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

export function MessageBubble({
  msg,
  userId,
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
}: MessageBubbleProps) {
  const isWhatsAppSelf = msg.sender_id === "openwa:self";
  const isMe = msg.sender_id === userId || isWhatsAppSelf;
  const isPinned = msg.is_pinned;

  return (
    <div
      className={clsx(
        "flex flex-col group mb-1 select-none [-webkit-touch-callout:none]",
        isMe ? "items-end" : "items-start",
      )}
      onTouchStart={(event) => {
        longPressTarget.current = msg;
        longPress.onTouchStart(event);
      }}
      onTouchMove={longPress.onTouchMove}
      onTouchEnd={longPress.onTouchEnd}
      onTouchCancel={longPress.onTouchCancel}
      onClickCapture={longPress.onClickCapture}
      onContextMenu={(e) => {
        e.preventDefault();
        menuOpener.current = document.activeElement as HTMLElement | null;
        menuFocusComposer.current = false;
        setContextMenu(msg);
      }}
    >
      {isPinned && (
        <div className={clsx("flex items-center gap-1 text-micro text-status-warning font-medium mb-0.5 px-1", isMe ? "flex-row-reverse" : "")}>
          <Pin className="w-3 h-3" /> Fixada
        </div>
      )}

      <div className={clsx("flex items-end gap-1.5 sm:gap-2 max-w-[85%] sm:max-w-[75%] lg:max-w-[65%]", isMe ? "flex-row-reverse" : "")}>
        {!isMe && (
          <Avatar className="w-6 h-6 sm:w-8 sm:h-8 flex-shrink-0 mb-1" title={resolveParticipantName(msg.sender_id, msg.sender_name)}>
            {resolveParticipantAvatar(msg.sender_id, msg.sender_avatar_url || msg.sender_avatar) && (
              <AvatarImage src={getMediaUrl(resolveParticipantAvatar(msg.sender_id, msg.sender_avatar_url || msg.sender_avatar)!)} alt="Avatar" />
            )}
            <AvatarFallback className={clsx("text-white text-caption font-bold", avatarColor(msg.sender_id))}>{getInitials(resolveParticipantName(msg.sender_id, msg.sender_name))}</AvatarFallback>
          </Avatar>
        )}

        <div className="relative">
          {msg.reply_to && (
            <div
              className={clsx(
                "mx-1 mb-[-4px] pt-2 pb-3 px-3 rounded-t-xl text-caption border-l-2",
                isMe ? "bg-primary-700/50 text-primary-200 border-l-primary-300" : "bg-muted text-muted-foreground border-l-primary-400",
              )}
            >
              <span className="font-semibold">{msg.reply_to.sender_name}</span>
              <p className="truncate max-w-[250px]">{msg.reply_to.content}</p>
            </div>
          )}

          <div
            className={clsx(
              "px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-2xl text-sm leading-relaxed shadow-sm relative flow-root min-w-[60px]",
              isMe ? "bg-primary text-primary-foreground rounded-br-sm sm:rounded-br-md" : "bg-card border border-border text-foreground rounded-bl-sm sm:rounded-bl-md",
            )}
          >
            {!isMe && (
              <div className="text-caption font-bold text-primary-600 dark:text-primary-400 mb-0.5 capitalize">{resolveParticipantName(msg.sender_id, msg.sender_name)}</div>
            )}

            {msg.attachments && msg.attachments.length > 0 && (
              <div className="mb-2">
                {msg.attachments.map((att, i) =>
                  att.type?.startsWith("image/") ? (
                    <button
                      key={i}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openAttachment(att);
                      }}
                      className="block rounded-lg overflow-hidden"
                    >
                      <PrivateAttachmentImage
                        src={resolveAttachmentUrl(att)}
                        fetchContent={fetchPrivateContent}
                        alt={att.name}
                        className="rounded-lg max-w-[280px] max-h-[200px] object-cover"
                        loading="lazy"
                        decoding="async"
                      />
                    </button>
                  ) : (
                    <button
                      key={i}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openAttachment(att);
                      }}
                      className={clsx("flex items-center gap-2 px-3 py-2 rounded-lg text-xs", isMe ? "bg-primary-700/40" : "bg-muted ")}
                    >
                      <FileIcon className="w-4 h-4 flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{att.name}</div>
                        <div className="text-micro opacity-70">{formatFileSize(att.size)}</div>
                      </div>
                    </button>
                  ),
                )}
              </div>
            )}

            <span className="whitespace-pre-wrap break-words">{msg.content}</span>

            <span
              className={clsx(
                "inline-flex items-center gap-1 ml-2 text-micro float-right mt-1.5 relative top-1",
                isMe ? "text-primary-200" : "text-muted-foreground",
              )}
            >
              {msg.is_edited && <span className="italic">editada</span>}
              {isWhatsAppSelf && <span className="italic opacity-80">via WhatsApp</span>}
              {formatMessageTime(msg.sent_at)}
              {isMe && (msg.read_by.length > 1 ? <CheckCheck className="w-3.5 h-3.5 text-primary-200" /> : <Check className="w-3.5 h-3.5" />)}
            </span>
          </div>

          {msg.delivery_status === "failed" && (
            <div
              className={clsx(
                "mt-1 flex items-center gap-1 text-caption text-status-error",
                isMe ? "justify-end" : "justify-start",
              )}
              title={msg.delivery_error || "Falha no envio pelo WhatsApp"}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Não entregue no WhatsApp{msg.delivery_error ? `: ${msg.delivery_error}` : ""}
              </span>
            </div>
          )}

          {msg.reactions && msg.reactions.length > 0 && (
            <div className={clsx("flex flex-wrap gap-1 mt-1", isMe ? "justify-end" : "justify-start")}>
              {msg.reactions.map((r) => (
                <button
                  key={r.emoji}
                  onClick={() => handleReaction(msg, r.emoji)}
                  className={clsx(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-caption border transition-colors",
                    r.user_ids.includes(userId)
                      ? "bg-primary-50 dark:bg-primary-900/30 border-primary-200 dark:border-primary-700 text-primary-600 dark:text-primary-400"
                      : "bg-card border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {r.emoji} <span className="font-medium">{r.user_ids.length}</span>
                </button>
              ))}
            </div>
          )}

          <div
            className={clsx(
              "absolute top-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center bg-card rounded-lg shadow-md border border-border overflow-hidden",
              isMe ? "left-0 -translate-x-full ml-[-8px]" : "right-0 translate-x-full mr-[-8px]",
            )}
          >
            {QUICK_REACTIONS.slice(0, 3).map((emoji) => (
              <button key={emoji} onClick={(e) => { e.stopPropagation(); handleReaction(msg, emoji); }} className="p-1.5 hover:bg-muted text-sm transition-colors">
                {emoji}
              </button>
            ))}
            <button onClick={(e) => { e.stopPropagation(); startReply(msg); }} className="p-1.5 hover:bg-muted text-muted-foreground transition-colors" title="Responder">
              <Reply className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                menuOpener.current = e.currentTarget;
                menuFocusComposer.current = false;
                setContextMenu(msg);
              }}
              aria-label="Ações da mensagem"
              aria-haspopup="dialog"
              className="p-1.5 hover:bg-muted text-muted-foreground transition-colors"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
