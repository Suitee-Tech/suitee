import { useId } from "react";
import { Button } from "../../../../shared/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../../../../shared/ui/dialog";
import { Textarea } from "../../../../shared/ui/textarea";
import { MoneyInput } from "../../../../shared/ui/money-input";

export interface RejectProposalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rejectReason: string;
  onReasonChange: (value: string) => void;
  rejectCounterValue: number | null;
  onCounterValueChange: (value: number | null) => void;
  isSubmitting: boolean;
  onConfirm: () => void;
}

export function RejectProposalDialog({
  open,
  onOpenChange,
  rejectReason,
  onReasonChange,
  rejectCounterValue,
  onCounterValueChange,
  isSubmitting,
  onConfirm,
}: RejectProposalDialogProps) {
  const counterId = useId();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Recusar / Contraproposta</DialogTitle>
        </DialogHeader>
        <div className="py-4">
          <div className="mb-3">
            <label htmlFor={counterId} className="text-xs font-bold text-foreground/80">
              Valor da contraproposta (opcional)
            </label>
            <MoneyInput
              id={counterId}
              withSymbol
              value={rejectCounterValue ?? undefined}
              onChange={(v) => onCounterValueChange(v ?? null)}
              placeholder="R$ 0,00"
              className="mt-2 w-full h-11 rounded-xl border border-border px-3 text-sm outline-none bg-card"
            />
          </div>
          <Textarea
            placeholder="Digite o motivo ou sua contraproposta..."
            value={rejectReason}
            onChange={(e) => onReasonChange(e.target.value)}
            className="min-h-[100px]"
          />
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancelar
          </Button>
          <Button onClick={onConfirm} disabled={isSubmitting}>
            {isSubmitting ? "Enviando..." : "Enviar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
