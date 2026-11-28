import {
  Copy,
  Edit3,
  Pin,
  PinOff,
  Reply,
  Trash2,
  X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '../../../../shared/ui/dialog';
import type { UIMessage } from '../../hooks/usePortalChannels';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏', '😮'];

export interface MessageActionsDialogProps {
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

export function MessageActionsDialog({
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
