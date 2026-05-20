import { useState, useEffect } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { clsx } from "clsx";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "default";
  doubleConfirm?: boolean;
  doubleConfirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "default",
  doubleConfirm = false,
  doubleConfirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [step, setStep] = useState(0);

  const handleConfirm = () => {
    if (doubleConfirm && step === 0) {
      setStep(1);
      return;
    }
    setStep(0);
    onConfirm();
  };

  const handleCancel = () => {
    setStep(0);
    onCancel();
  };

  useEffect(() => {
    if (!open) setStep(0);
  }, [open]);

  const iconBg =
    variant === "danger"
      ? "bg-status-critical-soft"
      : variant === "warning"
        ? "bg-status-warning-soft"
        : "bg-primary/10";

  const iconColor =
    variant === "danger"
      ? "text-status-critical"
      : variant === "warning"
        ? "text-status-warning"
        : "text-primary";

  const confirmVariant =
    variant === "danger"
      ? "destructive"
      : variant === "warning"
        ? "warning"
        : "default";

  const Icon = variant === "danger" ? ShieldAlert : AlertTriangle;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) handleCancel();
      }}
    >
      <AlertDialogContent className="gap-4">
        <div className="flex items-start gap-4">
          <div className={clsx("p-3 rounded-xl shrink-0", iconBg)}>
            <Icon className={clsx("w-6 h-6", iconColor)} />
          </div>
          <div className="flex-1 min-w-0">
            <AlertDialogTitle className="text-lg font-bold text-foreground">
              {title}
            </AlertDialogTitle>
            <AlertDialogDescription className="mt-1">
              {description}
            </AlertDialogDescription>
          </div>
        </div>

        {doubleConfirm && step === 1 && (
          <div className="p-4 bg-status-critical-soft border border-status-critical/30 rounded-xl">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-status-critical shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-status-critical">
                  {doubleConfirmLabel || "Tem certeza absoluta?"}
                </p>
                <p className="text-xs text-status-critical mt-1">
                  Esta acao pode ter impacto significativo nos registros
                  financeiros. Clique novamente para confirmar.
                </p>
              </div>
            </div>
          </div>
        )}

        <AlertDialogFooter>
          <Button variant="outline" onClick={handleCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={step === 1 ? "destructive" : confirmVariant}
            onClick={handleConfirm}
          >
            {step === 1 ? (
              <>
                <ShieldAlert className="w-4 h-4" /> Confirmar Definitivamente
              </>
            ) : (
              confirmLabel
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
