import { clsx } from 'clsx';
import {
  AlertCircle,
  Check,
  CheckCheck,
  FileText,
  Loader2,
  MoreHorizontal,
  Pin,
  RefreshCw,
} from 'lucide-react';
import { Button } from '../../../../shared/ui/button';
import { getMediaUrl } from '../../../../shared/media';
import { PrivateAttachmentImage } from '../../../../shared/components/PrivateAttachmentImage';
import { fetchPortalContent } from '../../services/portal-content';
import {
  getPortalInitials,
  getPortalMessageSender,
  formatPortalMessageDate,
} from '../../pages/PortalMessages.presentation';
import type { PortalMessageTimelineItem } from '../../pages/PortalMessages.presentation';
import type { Channel, UIMessage, PortalAttachment } from '../../hooks/usePortalChannels';

function isImageAttachment(attachment: PortalAttachment) {
  return Boolean(
    attachment.type?.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)$/i.test(attachment.url || ''),
  );
}

function formatFileSize(size?: number) {
  if (!size) return '';
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

interface PortalMessageItemProps {
  item: PortalMessageTimelineItem;
  channel: Channel;
  myAccountId: string | null;
  onReaction: (message: UIMessage, emoji: string) => void;
  onRetry: (message: UIMessage) => void;
  onMessageMenu: (message: UIMessage | null) => void;
  onViewAttachment: (url: string, title: string, type?: string) => void;
  resolveAttachmentUrl: (attachment: PortalAttachment) => string;
  menuOpenerRef: React.RefObject<HTMLButtonElement | null>;
  onMenuOpenerClick: (el: HTMLButtonElement, message: UIMessage) => void;
}

export function PortalMessageItem({
  item,
  channel,
  myAccountId,
  onReaction,
  onRetry,
  onMessageMenu,
  onViewAttachment,
  resolveAttachmentUrl,
  menuOpenerRef,
  onMenuOpenerClick,
}: PortalMessageItemProps) {
  if (item.type === 'date') {
    return (
      <div key={item.id} className="my-5 flex items-center gap-3" role="separator">
        <span className="h-px flex-1 bg-border" />
        <span className="rounded-full border border-border bg-card px-3 py-1 text-micro font-semibold text-muted-foreground shadow-sm">
          {formatPortalMessageDate(item.date)}
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>
    );
  }

  const message = item.message;
  const { isMe, name: senderName, avatar: senderAvatar } = getPortalMessageSender(message, channel, myAccountId);
  const status = message._status;
  const isInteractive = status === 'sent' || !status;

  return (
    <div className={clsx('group mb-3 flex items-end gap-2', isMe ? 'justify-end' : 'justify-start')}>
      {!isMe && (
        <div className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 text-micro font-bold text-primary-700">
          {senderAvatar ? <img src={getMediaUrl(senderAvatar)} alt="" className="size-full object-cover" /> : getPortalInitials(senderName)}
        </div>
      )}
      <div className={clsx('relative min-w-0 max-w-[82%] md:max-w-[70%]', isMe && 'order-first')}>
        <div className="flex items-start gap-1">
          <div
            className={clsx(
              'min-w-[72px] overflow-hidden rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm',
              isMe ? 'rounded-br-sm bg-primary text-primary-foreground' : 'rounded-bl-sm border border-border bg-card text-foreground',
              status === 'failed' && 'ring-1 ring-status-critical/50',
            )}
          >
            {message.reply_to && (
              <div
                className={clsx(
                  'mb-2 block w-full rounded-xl border-l-2 px-2 py-1.5 text-left text-caption',
                  isMe ? 'border-l-primary-200 bg-primary-700/50' : 'border-l-primary-500 bg-muted',
                )}
              >
                <strong className="block truncate">{message.reply_to.sender_name || 'Mensagem'}</strong>
                <span className="block truncate opacity-80">{message.reply_to.content}</span>
              </div>
            )}
            {!isMe && <p className="mb-0.5 text-caption font-bold text-primary-600">{senderName}</p>}
            {message.content && <p className="whitespace-pre-wrap break-words">{message.content}</p>}
            {message.attachments?.length ? (
              <div className="mt-2 space-y-1.5">
                {message.attachments.map((attachment, index) => {
                  const url = resolveAttachmentUrl(attachment);
                  return isImageAttachment(attachment) ? (
                    <button
                      key={attachment.id || attachment.name + "-" + index}
                      type="button"
                      aria-label={"Ver imagem: " + (attachment.name || "Imagem anexada")}
                      onClick={() => onViewAttachment(url, attachment.name || 'Imagem', attachment.type)}
                      className="block overflow-hidden rounded-xl border border-white/20 bg-black/5"
                    >
                      <PrivateAttachmentImage
                        src={url}
                        fetchContent={fetchPortalContent}
                        alt={attachment.name || 'Imagem anexada'}
                        className="h-40 w-full max-w-[280px] object-cover"
                      />
                    </button>
                  ) : (
                    <button
                      key={attachment.id || attachment.name + "-" + index}
                      type="button"
                      aria-label={"Abrir arquivo: " + (attachment.name || "Arquivo")}
                      onClick={() => onViewAttachment(url, attachment.name || 'Arquivo', attachment.type)}
                      className={clsx('flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left', isMe ? 'bg-primary-700/50' : 'bg-muted')}
                    >
                      <FileText className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-caption font-semibold">{attachment.name || 'Arquivo'}</span>
                        {attachment.size ? <span className="block text-caption opacity-70">{formatFileSize(attachment.size)}</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className={clsx('mt-1 flex items-center justify-end gap-1 text-caption', isMe ? 'text-primary-100' : 'text-muted-foreground')}>
              {message.is_pinned && <Pin className="size-3" />}
              {message.is_edited && <span className="italic">editada</span>}
              <span>{new Date(message.sent_at || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
              {status === 'sending' && <Loader2 className="size-3 animate-spin" />}
              {status === 'failed' && <AlertCircle className="size-3 text-status-critical" />}
              {isMe && status !== 'sending' && status !== 'failed' && (
                (message.read_by?.length || 0) > 1 ? <CheckCheck className="size-3.5 text-primary-200" /> : <Check className="size-3.5" />
              )}
            </div>
          </div>
          {isInteractive && (
            <button
              type="button"
              ref={(el) => { if (el) menuOpenerRef.current = el; }}
              onClick={(event) => {
                onMenuOpenerClick(event.currentTarget, message);
              }}
              aria-haspopup="dialog"
              className="mt-1 rounded-full p-1 text-muted-foreground opacity-70 transition hover:bg-muted hover:opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
              aria-label="Ações da mensagem"
            >
              <MoreHorizontal className="size-4" />
            </button>
          )}
        </div>

        {message.reactions?.length ? (
          <div className={clsx('mt-1 flex flex-wrap gap-1', isMe && 'justify-end')}>
            {message.reactions.map((reaction) => {
              const mine = reaction.user_ids.includes(myAccountId || 'me');
              return (
                <button
                  key={reaction.emoji}
                  type="button"
                  onClick={() => void onReaction(message, reaction.emoji)}
                  className={clsx(
                    'rounded-full border px-2 py-0.5 text-caption font-semibold shadow-sm transition',
                    mine ? 'border-primary-300 bg-primary-50 text-primary-700' : 'border-border bg-card text-foreground hover:border-primary-200',
                  )}
                  aria-label={`${mine ? 'Remover' : 'Adicionar'} reação ${reaction.emoji}`}
                >
                  {reaction.emoji} {reaction.user_ids.length}
                </button>
              );
            })}
          </div>
        ) : null}

        {isMe && status === 'failed' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void onRetry(message)}
            className="mt-1 h-auto gap-1 px-2 py-1 text-caption font-bold text-status-critical hover:text-status-critical"
          >
            <RefreshCw className="size-3.5" /> Reenviar
          </Button>
        )}
      </div>
    </div>
  );
}
