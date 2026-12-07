import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../../ui/alert-dialog";

export type ConfirmState =
  | { open: false }
  | { open: true; mode: "clear" }
  | { open: true; mode: "delete"; conversationId: string; title: string };

interface ChatConfirmDialogProps {
  confirmState: ConfirmState;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
}

export function ChatConfirmDialog({ confirmState, onOpenChange, onConfirm }: ChatConfirmDialogProps) {
  const [pending, setPending] = useState(false);

  return (
    <AlertDialog
      open={confirmState.open}
      onOpenChange={(o) => {
        if (!o && !pending) onOpenChange(false);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {confirmState.open && confirmState.mode === "clear" ? "Limpar histórico?" : "Excluir conversa?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {confirmState.open && confirmState.mode === "clear"
              ? "Isso remove todas as conversas do histórico desta conta. Você pode iniciar novas conversas depois."
              : confirmState.open && confirmState.mode === "delete"
                ? `A conversa "${confirmState.title}" será removida permanentemente.`
                : "Essa ação não pode ser desfeita."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(e) => {
              e.preventDefault();
              if (pending) return;
              setPending(true);
              void onConfirm().finally(() => setPending(false));
            }}
          >
            {pending ? "Removendo…" : "Confirmar"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
