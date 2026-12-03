import { useEffect, useState } from "react";
import { XCircle } from "lucide-react";
import { clsx } from "clsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../../../../shared/ui/dialog";
import { Button } from "../../../../../shared/ui/button";
import { REJECTION_REASON_PRESETS } from "./documentationUtils";

interface ChecklistRejectionDialogProps {
  open: boolean;
  itemName: string;
  partyLabel?: string | null;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

/** Diálogo focado para reprovar um documento com motivo claro ao cliente. */
export function ChecklistRejectionDialog({
  open,
  itemName,
  partyLabel,
  submitting = false,
  onClose,
  onConfirm,
}: ChecklistRejectionDialogProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setReason("");
      setError("");
    }
  }, [open, itemName]);

  const submit = () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Informe o motivo da rejeição.");
      return;
    }
    setError("");
    void onConfirm(trimmed);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !submitting && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-foreground">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-status-critical-soft text-status-critical">
              <XCircle className="h-4 w-4" aria-hidden="true" />
            </span>
            Rejeitar e solicitar correção
          </DialogTitle>
          <DialogDescription>
            <span className="font-semibold text-foreground">{itemName}</span>
            {partyLabel ? ` · ${partyLabel}` : ""}. O motivo será exibido no Portal do Cliente para reenvio.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-micro font-bold uppercase tracking-wide text-muted-foreground">
              Motivos frequentes
            </p>
            <div className="flex flex-wrap gap-1.5">
              {REJECTION_REASON_PRESETS.map((preset) => {
                const active = reason.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setReason(preset);
                      setError("");
                    }}
                    className={clsx(
                      "rounded-full border px-2.5 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-status-critical bg-status-critical-soft text-status-critical"
                        : "border-border bg-card text-foreground/85 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="checklist-rejection-reason" className="text-xs font-bold text-foreground">
              Descrição para o cliente
            </label>
            <textarea
              id="checklist-rejection-reason"
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError("");
              }}
              placeholder="Ex.: Foto cortada na parte inferior; envie novamente com o CPF legível."
              disabled={submitting}
              className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            {error && <p className="text-xs font-medium text-status-critical">{error}</p>}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="button" variant="destructive" onClick={submit} disabled={submitting}>
            {submitting ? "Rejeitando..." : "Rejeitar e notificar cliente"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
