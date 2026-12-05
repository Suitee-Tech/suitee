import { Dialog, DialogContent, DialogTitle } from "../../../ui/dialog";
import { Reply, Copy, Pin, PinOff, Edit3, Trash2 } from "lucide-react";
import type { Message } from "../../../services/message.service";
import { QUICK_REACTIONS } from "../presentation";

interface MessageContextMenuProps {
  contextMenu: Message;
  userId: string;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  menuOpener: React.MutableRefObject<HTMLElement | null>;
  menuFocusComposer: React.MutableRefObject<boolean>;
  onClose: () => void;
  onReply: (msg: Message) => void;
  onCopy: (msg: Message) => void;
  onTogglePin: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onDelete: (msg: Message) => void;
  onReaction: (msg: Message, emoji: string) => void;
}

export function MessageContextMenu({
  contextMenu,
  userId,
  textareaRef,
  menuOpener,
  menuFocusComposer,
  onClose,
  onReply,
  onCopy,
  onTogglePin,
  onEdit,
  onDelete,
  onReaction,
}: MessageContextMenuProps) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        aria-describedby={undefined}
        className="sm:max-w-sm gap-0 overflow-hidden p-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = menuFocusComposer.current ? textareaRef.current : menuOpener.current;
          if (target?.isConnected) target.focus();
          else textareaRef.current?.focus();
        }}
      >
        <DialogTitle className="border-b border-border px-4 py-3 text-sm font-bold">Ações da mensagem</DialogTitle>
        <div className="py-1">
          <button onClick={() => onReply(contextMenu)} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors">
            <Reply className="w-4 h-4 text-muted-foreground" /> Responder
          </button>

          <div className="flex items-center gap-1 px-4 py-2 border-t border-b border-border ">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                aria-label={`Reagir ${emoji}`}
                onClick={() => {
                  onReaction(contextMenu, emoji);
                  onClose();
                }}
                className="p-1.5 hover:bg-muted rounded-lg text-base transition-colors"
              >
                {emoji}
              </button>
            ))}
          </div>

          <button onClick={() => onCopy(contextMenu)} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors">
            <Copy className="w-4 h-4 text-muted-foreground" /> Copiar
          </button>

          <button
            onClick={() => {
              onTogglePin(contextMenu);
              onClose();
            }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors"
          >
            {contextMenu.is_pinned ? <PinOff className="w-4 h-4 text-muted-foreground" /> : <Pin className="w-4 h-4 text-muted-foreground" />}
            {contextMenu.is_pinned ? "Desafixar" : "Fixar"}
          </button>

          {contextMenu.sender_id === userId && (
            <>
              <button onClick={() => onEdit(contextMenu)} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors">
                <Edit3 className="w-4 h-4 text-muted-foreground" /> Editar
              </button>
              <button
                onClick={() => {
                  onDelete(contextMenu);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-status-critical hover:bg-status-critical-soft dark:hover:bg-status-critical/20 transition-colors"
              >
                <Trash2 className="w-4 h-4" /> Apagar
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
