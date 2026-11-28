import { clsx } from 'clsx';
import {
  Check,
  Copy,
  Edit3,
  Loader2,
  Paperclip,
  Pin,
  PinOff,
  Reply,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '../../../../shared/ui/dialog';
import { Button } from '../../../../shared/ui/button';
import type { Channel, UIMessage, PortalAttachment } from '../../hooks/usePortalChannels';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏', '😮'];

interface MessageActionsDialogProps {
  messageMenu: UIMessage | null;
  onMessageMenu: (m: UIMessage | null) => void;
  onMenuAction: (message: UIMessage, action: (m: UIMessage) => void) => void;
  onStartReply: (m: UIMessage) => void;
  onStartEdit: (m: UIMessage) => void;
  onDelete: (m: UIMessage) => void;
  onTogglePin: (m: UIMessage) => void;
  onCopy: (m: UIMessage) => void;
  onReaction: (m: UIMessage, emoji: string) => void;
  myAccountId: string | null;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  menuOpener: React.RefObject<HTMLButtonElement | null>;
  menuFocusComposer: React.RefObject<boolean>;
}

function MessageActionsDialog({
  messageMenu,
  onMessageMenu,
  onMenuAction,
  onStartReply,
  onStartEdit,
  onDelete,
  onTogglePin,
  onCopy,
  onReaction,
  myAccountId,
  textareaRef,
  menuOpener,
  menuFocusComposer,
}: MessageActionsDialogProps) {
  if (!messageMenu) return null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onMessageMenu(null); }}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="sm:max-w-sm gap-0 overflow-hidden p-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = menuFocusComposer.current ? textareaRef.current : menuOpener.current;
          if (target?.isConnected) target.focus();
          else textareaRef.current?.focus();
        }}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <DialogTitle className="text-sm font-bold text-foreground">Ações da mensagem</DialogTitle>
          <button type="button" onClick={() => onMessageMenu(null)} className="rounded-full p-1 text-muted-foreground hover:bg-muted" aria-label="Fechar">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex justify-center gap-1 border-b border-border px-3 py-2">
          {QUICK_REACTIONS.map((emoji) => (
            <button key={emoji} type="button" onClick={() => void onReaction(messageMenu, emoji)} className="rounded-xl p-2 text-xl hover:bg-muted" aria-label={`Reagir ${emoji}`}>
              {emoji}
            </button>
          ))}
        </div>
        <div className="py-1">
          <button type="button" onClick={() => onMenuAction(messageMenu, onStartReply)} className="flex w-full items-center gap-3 px-4 py-3 text-sm hover:bg-muted">
            <Reply className="size-4 text-muted-foreground" />Responder
          </button>
          <button type="button" onClick={() => void onCopy(messageMenu)} className="flex w-full items-center gap-3 px-4 py-3 text-sm hover:bg-muted">
            <Copy className="size-4 text-muted-foreground" />Copiar
          </button>
          <button type="button" onClick={() => void onTogglePin(messageMenu)} className="flex w-full items-center gap-3 px-4 py-3 text-sm hover:bg-muted">
            {messageMenu.is_pinned ? <PinOff className="size-4 text-muted-foreground" /> : <Pin className="size-4 text-muted-foreground" />}
            {messageMenu.is_pinned ? 'Desafixar' : 'Fixar'}
          </button>
          {(messageMenu.sender_id === myAccountId || messageMenu.sender_id === 'me') && (
            <>
              <button type="button" onClick={() => onMenuAction(messageMenu, onStartEdit)} className="flex w-full items-center gap-3 px-4 py-3 text-sm hover:bg-muted">
                <Edit3 className="size-4 text-muted-foreground" />Editar
              </button>
              <button type="button" onClick={() => void onDelete(messageMenu)} className="flex w-full items-center gap-3 px-4 py-3 text-sm text-status-critical hover:bg-status-critical-soft">
                <Trash2 className="size-4" />Apagar
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface PortalChatComposerProps {
  channel: Channel;
  myAccountId: string | null;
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
  emojiOpen: boolean;
  onEmojiOpen: (v: boolean) => void;
  messageMenu: UIMessage | null;
  onMessageMenu: (message: UIMessage | null) => void;
  onReaction: (message: UIMessage, emoji: string) => void;
  onStartReply: (message: UIMessage) => void;
  onStartEdit: (message: UIMessage) => void;
  onDelete: (message: UIMessage) => void;
  onTogglePin: (message: UIMessage) => void;
  onCopy: (message: UIMessage) => void;
  fileRef: React.RefObject<HTMLInputElement | null>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  menuOpener: React.RefObject<HTMLButtonElement | null>;
  menuFocusComposer: React.RefObject<boolean>;
  onMenuAction: (message: UIMessage, action: (m: UIMessage) => void) => void;
}

export function PortalChatComposer({
  channel,
  myAccountId,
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
  emojiOpen,
  onEmojiOpen,
  messageMenu,
  onMessageMenu,
  onReaction,
  onStartReply,
  onStartEdit,
  onDelete,
  onTogglePin,
  onCopy,
  fileRef,
  textareaRef,
  menuOpener,
  menuFocusComposer,
  onMenuAction,
}: PortalChatComposerProps) {
  return (
    <>
      <div className="border-t border-border bg-card px-3 py-3 md:px-5">
        {(replyTo || editingMessage) && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-border bg-muted px-3 py-2 text-caption">
            <div className="min-w-0 border-l-2 border-primary-500 pl-2">
              <strong className="block text-primary-700">{editingMessage ? 'Editando mensagem' : `Respondendo a ${replyTo?.sender_name || 'mensagem'}`}</strong>
              <span className="block truncate text-muted-foreground">{(editingMessage || replyTo)?.content}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                onCancelReply();
                onCancelEdit();
              }}
              className="shrink-0 rounded-full p-1 text-muted-foreground hover:bg-card"
              aria-label="Cancelar"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {(pendingAttachments.length > 0 || uploading) && (
          <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
            {pendingAttachments.map((attachment, index) => (
              <div key={`${attachment.name}-${index}`} className="flex max-w-[220px] shrink-0 items-center gap-2 rounded-xl border border-border bg-muted px-3 py-2 text-caption">
                <Paperclip className="size-3.5 shrink-0 text-primary-600" />
                <span className="truncate font-medium">{attachment.name}</span>
                <button type="button" onClick={() => onRemoveAttachment(index)} aria-label={`Remover ${attachment.name}`}>
                  <X className="size-3.5 text-muted-foreground" />
                </button>
              </div>
            ))}
            {uploading && (
              <div className="flex shrink-0 items-center gap-2 rounded-xl border border-border bg-muted px-3 py-2 text-caption text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Enviando arquivo…
              </div>
            )}
          </div>
        )}

        {channel.status === 'closed' ? (
          <div className="rounded-xl border border-border bg-muted px-4 py-3 text-center text-sm text-muted-foreground">Esta conversa foi encerrada.</div>
        ) : (
          <form onSubmit={onSubmit} className="flex items-end gap-1.5 md:gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => void onFileSelect(event.target.files)}
            />
            {!editingMessage && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="size-10 shrink-0 rounded-full text-muted-foreground"
                aria-label="Anexar arquivos"
              >
                <Paperclip className="size-5" />
              </Button>
            )}
            <div className="relative flex min-w-0 flex-1 items-end rounded-2xl border border-border bg-muted focus-within:border-primary-400 focus-within:ring-2 focus-within:ring-primary-100">
              <textarea
                ref={textareaRef}
                aria-label="Mensagem"
                value={input}
                rows={1}
                onChange={(event) => onInputChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void onSubmit();
                  }
                }}
                placeholder={editingMessage ? 'Edite sua mensagem' : 'Digite uma mensagem'}
                className="max-h-32 min-h-11 flex-1 resize-none bg-transparent px-3 py-3 text-sm leading-5 outline-none"
              />
              <div className="relative mb-0.5 mr-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => onEmojiOpen(!emojiOpen)}
                  className={clsx('size-9 rounded-full text-muted-foreground', emojiOpen && 'text-primary-600')}
                  aria-label="Adicionar emoji"
                >
                  <Smile className="size-5" />
                </Button>
                {emojiOpen && (
                  <div className="absolute bottom-11 right-0 z-30 flex gap-0.5 rounded-2xl border border-border bg-card p-2 shadow-xl">
                    {QUICK_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          onInputChange(input + emoji);
                          onEmojiOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="rounded-xl p-1.5 text-lg hover:bg-muted"
                        aria-label={`Emoji ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <Button
              type="submit"
              variant="success"
              size="icon"
              disabled={uploading || (!input.trim() && pendingAttachments.length === 0)}
              className="size-11 shrink-0 rounded-full"
              aria-label={editingMessage ? 'Salvar edição' : 'Enviar mensagem'}
            >
              {editingMessage ? <Check className="size-5" /> : <Send className="size-5" />}
            </Button>
          </form>
        )}
        <p className="mt-1.5 hidden text-center text-caption text-muted-foreground md:block">Enter envia · Shift + Enter quebra a linha</p>
      </div>

      <MessageActionsDialog
        messageMenu={messageMenu}
        onMessageMenu={onMessageMenu}
        onMenuAction={onMenuAction}
        onStartReply={onStartReply}
        onStartEdit={onStartEdit}
        onDelete={onDelete}
        onTogglePin={onTogglePin}
        onCopy={onCopy}
        onReaction={onReaction}
        myAccountId={myAccountId}
        textareaRef={textareaRef}
        menuOpener={menuOpener}
        menuFocusComposer={menuFocusComposer}
      />
    </>
  );
}
