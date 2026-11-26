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
  return (
    <AlertDialog
      open={confirmState.open}
      onOpenChange={(o) => {
        if (!o) onOpenChange(false);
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
              : "Essa ação não pode ser desfeita."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={onConfirm}
          >
            Confirmar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
