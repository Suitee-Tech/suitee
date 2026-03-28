import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { AlertTriangle, X, ShieldAlert } from "lucide-react";
import { clsx } from "clsx";
import { useTheme } from "../context/ThemeContext";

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
  const { resolvedMode } = useTheme();
  const isDark = resolvedMode === "dark";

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
      ? "bg-rose-100"
      : variant === "warning"
        ? "bg-amber-100"
        : "bg-primary-100";

  const iconColor =
    variant === "danger"
      ? "text-rose-600"
      : variant === "warning"
        ? "text-amber-600"
        : "text-primary-600";

  const confirmBg =
    variant === "danger"
      ? "bg-rose-600 hover:bg-rose-700"
      : variant === "warning"
        ? "bg-amber-600 hover:bg-amber-700"
        : "bg-primary-600 hover:bg-primary-700";

  const Icon = variant === "danger" ? ShieldAlert : AlertTriangle;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleCancel}
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            className={clsx(
              "relative rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden",
              isDark ? "bg-slate-800" : "bg-white"
            )}
          >
            <div className="px-6 pt-6 pb-0 flex items-start gap-4">
              <div className={clsx("p-3 rounded-xl flex-shrink-0", iconBg)}>
                <Icon className={clsx("w-6 h-6", iconColor)} />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  className={clsx(
                    "text-lg font-bold",
                    isDark ? "text-slate-100" : "text-slate-900"
                  )}
                >
                  {title}
                </h3>
                <p
                  className={clsx(
                    "text-sm mt-1",
                    isDark ? "text-slate-400" : "text-slate-500"
                  )}
                >
                  {description}
                </p>
              </div>
              <button
                onClick={handleCancel}
                className={clsx(
                  "p-1.5 rounded-lg transition-colors flex-shrink-0",
                  isDark
                    ? "text-slate-400 hover:text-slate-200 hover:bg-slate-700"
                    : "text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                )}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <AnimatePresence mode="wait">
              {doubleConfirm && step === 1 && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="mx-6 mt-4 p-4 bg-rose-50 border border-rose-200 rounded-xl">
                    <div className="flex items-start gap-3">
                      <ShieldAlert className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-rose-900">
                          {doubleConfirmLabel || "Tem certeza absoluta?"}
                        </p>
                        <p className="text-xs text-rose-700 mt-1">
                          Esta acao pode ter impacto significativo nos registros
                          financeiros. Clique novamente para confirmar.
                        </p>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="px-6 py-5 flex items-center justify-end gap-3">
              <button
                onClick={handleCancel}
                className={clsx(
                  "px-5 py-2.5 border text-sm font-bold rounded-xl transition-colors",
                  isDark
                    ? "bg-slate-700 border-slate-600 text-slate-200 hover:bg-slate-600"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                )}
              >
                {cancelLabel}
              </button>
              <motion.button
                onClick={handleConfirm}
                whileTap={{ scale: 0.97 }}
                className={clsx(
                  "flex items-center gap-2 px-6 py-2.5 text-white text-sm font-bold rounded-xl transition-colors shadow-sm",
                  step === 1 ? "bg-rose-600 hover:bg-rose-700" : confirmBg,
                )}
              >
                {step === 1 ? (
                  <>
                    <ShieldAlert className="w-4 h-4" /> Confirmar
                    Definitivamente
                  </>
                ) : (
                  confirmLabel
                )}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}