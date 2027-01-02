import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, ShieldAlert } from "lucide-react";

import { chargeService } from "../services/charge.service";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "../ui/alert-dialog";
import { Button } from "../ui/button";

interface CancelarCobrancaDialogProps {
  open: boolean;
  title?: string;
  description?: string;
  contextLine?: string;
  confirmLabel?: string;
  loadingText?: string;
  /** ID opcional da cobrança para hidratar `gateway_context` quando a listagem omitiu o campo. */
  chargeId?: string;
  /** Contexto opcional do link online para evitar prometer cancelamento falso. */
  hasActivePaymentLink?: boolean;
  supportsRemoteCancel?: boolean;
  providerName?: string;
  isSandbox?: boolean;
  /** Painel de efeitos financeiros/contábeis (ex.: <SettlementEffects />). */
  effects?: ReactNode;
  /** Se falso, não exige motivo (usado em baixas/aprovações simples). */
  requireReason?: boolean;
  minReasonLength?: number;
  /** "destructive" (cancela/estorna) ou "default" (baixa/aprova/processa). */
  variant?: "destructive" | "default";
  /** Alarga o diálogo para acomodar o painel de efeitos. */
  wide?: boolean;
  onConfirm: (reason: string) => Promise<void>;
  onCancel: () => void;
}

const DEFAULT_MIN_REASON = 5;

function buildDefaultCancelDescription(opts: {
  chargeId?: string;
  hasActivePaymentLink?: boolean;
  supportsRemoteCancel?: boolean;
  providerName?: string;
  isSandbox?: boolean;
}): string {
  const base = "Esta ação não pode ser desfeita e o lançamento ficará registrado como cancelado no histórico.";
  if (!opts.hasActivePaymentLink || opts.isSandbox) return base;
  const prov = opts.providerName ? ` em ${opts.providerName}` : " no provedor";
  if (opts.supportsRemoteCancel === false) {
    return `${base} Atenção: o provedor não suporta cancelamento automático do link${prov} — encerre-o manualmente no painel do provedor. Se pago posteriormente, o evento cairá em revisão manual.`;
  }
  if (opts.supportsRemoteCancel === undefined) {
    return `${base} Atenção: verifique no painel do provedor se o link de pagamento${prov} foi encerrado (nem todos os provedores suportam cancelamento automático).`;
  }
  return `${base} O cancelamento do link de pagamento será enfileirado automaticamente${prov} (boletos já agendados podem compensar em até 3 dias úteis).`;
}

export function CancelarCobrancaDialog({
  open,
  title = "Cancelar Cobrança",
  description,
  contextLine,
  confirmLabel = "Cancelar Cobrança",
  loadingText = "Cancelando...",
  chargeId,
  hasActivePaymentLink,
  supportsRemoteCancel,
  providerName,
  isSandbox,
  effects,
  requireReason = true,
  minReasonLength = DEFAULT_MIN_REASON,
  variant = "destructive",
  wide = false,
  onConfirm,
  onCancel,
}: CancelarCobrancaDialogProps) {
  const [hydratedSupportsCancel, setHydratedSupportsCancel] = useState<boolean | undefined>(undefined);
  const [hydratedProviderName, setHydratedProviderName] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!open || !chargeId || !hasActivePaymentLink || isSandbox || supportsRemoteCancel !== undefined) {
      setHydratedSupportsCancel(undefined);
      setHydratedProviderName(undefined);
      return;
    }
    let cancelled = false;
    chargeService
      .getById(chargeId)
      .then((res) => {
        if (cancelled) return;
        const ctx = (res as { data?: { gateway_context?: { supports_remote_cancel?: boolean; provider_display_name?: string } } })?.data?.gateway_context
          ?? (res as { gateway_context?: { supports_remote_cancel?: boolean; provider_display_name?: string } })?.gateway_context;
        if (ctx) {
          setHydratedSupportsCancel(ctx.supports_remote_cancel);
          setHydratedProviderName(ctx.provider_display_name);
        }
      })
      .catch(() => {
        // Permanece com a orientação segura até confirmar suporte remoto.
      });
    return () => {
      cancelled = true;
    };
  }, [open, chargeId, hasActivePaymentLink, isSandbox, supportsRemoteCancel]);

  const resolvedDescription =
    description ??
    buildDefaultCancelDescription({
      hasActivePaymentLink,
      supportsRemoteCancel: supportsRemoteCancel ?? hydratedSupportsCancel,
      providerName: providerName ?? hydratedProviderName,
      isSandbox,
    });
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    setReason("");
    setSubmitting(false);
    setTouched(false);
  }, [open, chargeId]);

  const reasonId = useId();
  const reasonErrorId = `${reasonId}-error`;
  const trimmed = reason.trim();
  const tooShort = trimmed.length < minReasonLength;
  const showError = requireReason && touched && tooShort;
  const destructive = variant === "destructive";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (requireReason) {
      setTouched(true);
      if (tooShort) return;
    }
    setSubmitting(true);
    try {
      await onConfirm(requireReason ? trimmed : "");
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
      <AlertDialogContent className={wide ? "gap-4 sm:max-w-lg" : "gap-4"}>
        <div className="flex items-start gap-4">
          <div className={destructive ? "shrink-0 rounded-xl bg-status-critical-soft p-3" : "shrink-0 rounded-xl bg-status-ok-soft p-3"}>
            {destructive ? <ShieldAlert className="h-6 w-6 text-status-critical" /> : <CheckCircle2 className="h-6 w-6 text-status-ok" />}
          </div>
          <div className="min-w-0 flex-1">
            <AlertDialogTitle className="text-lg font-bold text-foreground">{title}</AlertDialogTitle>
            {contextLine && <p className="mt-1 truncate text-sm font-medium text-foreground/80">{contextLine}</p>}
            {resolvedDescription && <AlertDialogDescription className="mt-2">{resolvedDescription}</AlertDialogDescription>}
          </div>
        </div>

        {effects && <div className="mt-1">{effects}</div>}

        <form onSubmit={handleSubmit} className="space-y-2">
          {requireReason && (
            <>
              <label htmlFor={reasonId} className="block text-sm font-bold text-foreground">
                Motivo *
              </label>
              <textarea
                id={reasonId}
                aria-invalid={showError}
                aria-describedby={showError ? reasonErrorId : undefined}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onBlur={() => setTouched(true)}
                rows={3}
                placeholder="Ex: erro de digitação no valor, renegociação acordada, duplicado…"
                className={`w-full resize-y rounded-xl border bg-muted px-3 py-2 text-sm outline-none transition-all focus:bg-card ${
                  showError
                    ? "border-status-critical focus:ring-2 focus:ring-status-critical/20"
                    : "border-border focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
                }`}
                autoFocus
                disabled={submitting}
              />
              {showError ? (
                <p id={reasonErrorId} role="alert" className="text-xs text-status-critical">Descreva o motivo (mínimo {minReasonLength} caracteres) — ele entra no histórico de auditoria.</p>
              ) : (
                <p className="text-xs text-muted-foreground">O motivo é registrado na trilha de auditoria e fica visível a operadores futuros.</p>
              )}
            </>
          )}

          <AlertDialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
              Voltar
            </Button>
            <Button
              type="submit"
              variant={destructive ? "destructive" : "success"}
              loading={submitting}
              loadingText={loadingText}
              disabled={requireReason && tooShort && touched}
            >
              {destructive && <ShieldAlert className="h-4 w-4" />} {confirmLabel}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
