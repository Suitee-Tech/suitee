import { useEffect, useState, type FormEvent } from "react";
import { ShieldAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

export { CancelarCobrancaDialog } from "../../shared/components/CancelarCobrancaDialog";

interface CancelarCobrancaDialogProps {
  open: boolean;
  title?: string;
  description?: string;
  // Quando preenchido, mostra um sub-título com o que está sendo cancelado
  // (ex: descrição da cobrança ou nome do corretor) para evitar ambiguidade.
  contextLine?: string;
  onConfirm: (reason: string) => Promise<void>;
  onCancel: () => void;
}

// MIN_REASON_LENGTH balanceia ruído (placeholder "x") vs. fricção. 5 chars
// já força uma palavra real sem virar friction. Sem o motivo, perdemos o
// principal valor do audit (justificativa rastreável). Backend também
// valida — esta é a primeira linha de defesa, não a única.
const MIN_REASON_LENGTH = 5;

function CancelarCobrancaDialogApp({
  open,
  title = "Cancelar Cobrança",
  description = "Esta ação não pode ser desfeita. O link de pagamento será desativado e o lançamento ficará registrado como CANCELADO no histórico.",
  contextLine,
  onConfirm,
  onCancel,
}: CancelarCobrancaDialogProps) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) {
      setReason("");
      setSubmitting(false);
      setTouched(false);
    }
  }, [open]);

  const trimmed = reason.trim();
  const tooShort = trimmed.length < MIN_REASON_LENGTH;
  const showError = touched && tooShort;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (tooShort) return;
    setSubmitting(true);
    try {
      await onConfirm(trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !submitting) onCancel();
      }}
    >
      <AlertDialogContent className="gap-4">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl shrink-0 bg-status-critical-soft">
            <ShieldAlert className="w-6 h-6 text-status-critical" />
          </div>
          <div className="flex-1 min-w-0">
            <AlertDialogTitle className="text-lg font-bold text-foreground">
              {title}
            </AlertDialogTitle>
            {contextLine && (
              <p className="mt-1 text-sm font-medium text-foreground/80 truncate">
                {contextLine}
              </p>
            )}
            <AlertDialogDescription className="mt-2">
              {description}
            </AlertDialogDescription>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2">
          <label htmlFor="cancel-reason" className="block text-sm font-bold text-foreground">
            Motivo *
          </label>
          <textarea
            id="cancel-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            rows={3}
            placeholder="Ex: erro de digitação no valor, renegociação acordada, duplicado…"
            className={`w-full resize-y px-3 py-2 rounded-xl border bg-muted focus:bg-card transition-all outline-none text-sm ${
              showError
                ? "border-status-critical focus:ring-2 focus:ring-status-critical/20"
                : "border-border focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
            }`}
            autoFocus
            disabled={submitting}
          />
          {showError ? (
            <p className="text-xs text-status-critical">
              Descreva o motivo (mínimo {MIN_REASON_LENGTH} caracteres) — ele entra no histórico de auditoria.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              O motivo é registrado no audit trail e fica visível a operadores futuros.
            </p>
          )}

          <AlertDialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
              Voltar
            </Button>
            <Button
              type="submit"
              variant="destructive"
              loading={submitting}
              loadingText="Cancelando..."
              disabled={tooShort && touched}
            >
              <ShieldAlert className="w-4 h-4" /> Cancelar Cobrança
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

void CancelarCobrancaDialogApp;
