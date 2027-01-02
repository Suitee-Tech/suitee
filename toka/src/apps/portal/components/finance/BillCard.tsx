/**
 * BillCard — card de uma cobrança individual no portal financeiro.
 *
 * Extrai o JSX de cobrança que estava inline em PortalFinance.tsx.
 * Wave XXVI.
 */
import { useEffect, useState } from "react";
import { clsx } from "clsx";
import { Barcode, CreditCard, ExternalLink, QrCode, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { portalService, type PortalCharge } from "../../services/portal.service";
import { formatISODateBR } from "../../../../shared/utils/format";
import { Button } from "../../../../shared/ui/button";
import { MetricValue } from "../../../../shared/ui/metric-value";
import { PDFDownloadButton } from "../PDFDownloadButton";
import { PortalChargeBreakdown, shouldShowChargeBreakdown } from "../PortalChargeBreakdown";
import { safeExternalUrl } from "../../../../shared/utils/sanitizeHtmlUrl";

export function formatCurrencyBRL(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function openSafePaymentUrl(paymentUrl: string): void {
  const safe = safeExternalUrl(paymentUrl, { allowRelative: false, httpsOnly: true });
  if (!safe) {
    toast.error("Link de pagamento inválido ou inseguro. Solicite um novo link à imobiliária.");
    return;
  }
  window.open(safe, "_blank", "noopener,noreferrer");
}

export function getPortalPaymentCta(methods?: string[]): { label: string; Icon: typeof QrCode } {
  const normalized = (methods ?? []).map((m) => m.toUpperCase());
  if (normalized.length === 1 && normalized[0] === "PIX") {
    return { label: "Pagar via PIX", Icon: QrCode };
  }
  if (normalized.length === 1 && normalized[0] === "BOLETO") {
    return { label: "Ver boleto", Icon: Barcode };
  }
  if (normalized.length === 1 && normalized[0] === "CARD") {
    return { label: "Pagar com cartão", Icon: CreditCard };
  }
  return { label: "Pagar agora", Icon: ExternalLink };
}

export function getPortalRemainingAmount(bill: PortalCharge): number {
  if (typeof bill.remaining_amount_cents === "number" && bill.remaining_amount_cents >= 0 && (bill.status === "PARTIALLY_PAID" || (bill.paid_amount ?? 0) > 0)) {
    return bill.remaining_amount_cents / 100;
  }
  const total = Number.isFinite(bill.total_amount) ? bill.total_amount : bill.amount;
  const paid = typeof bill.paid_amount === "number" && Number.isFinite(bill.paid_amount) ? bill.paid_amount : 0;
  return Math.max(0, total - paid);
}

const STATUS_LABEL: Record<string, string> = {
  OVERDUE: "Vencida",
  PENDING: "Em aberto",
  PAID: "Pago",
  PARTIALLY_PAID: "Pago parcial",
  CANCELLED: "Cancelada",
  REVERSED: "Estornada",
};

const STATUS_BADGE_CLASS: Record<string, string> = {
  OVERDUE: "bg-status-critical-soft text-status-critical",
  PENDING: "bg-muted text-muted-foreground",
  PAID: "bg-status-ok-soft text-status-ok",
  PARTIALLY_PAID: "bg-status-warning-soft text-status-warning",
  CANCELLED: "bg-muted text-muted-foreground",
  REVERSED: "bg-status-critical-soft text-status-critical",
};

interface BillCardProps {
  bill: PortalCharge;
  onRefresh?: () => void;
}

const REISSUE_COOLDOWN_MS = 15 * 60 * 1000;

export function BillCard({ bill, onRefresh }: BillCardProps) {
  const [requestingLink, setRequestingLink] = useState(false);
  const [requestedAtLocal, setRequestedAtLocal] = useState<string | null>(bill.link_reissue_requested_at ?? null);

  useEffect(() => {
    setRequestedAtLocal(bill.link_reissue_requested_at ?? null);
  }, [bill.id, bill.link_reissue_requested_at]);

  const inCooldown = Boolean(
    requestedAtLocal &&
      !Number.isNaN(Date.parse(requestedAtLocal)) &&
      Date.now() - Date.parse(requestedAtLocal) < REISSUE_COOLDOWN_MS,
  );

  const isPartial = bill.status === "PARTIALLY_PAID";
  const isOpen = bill.status === "PENDING" || bill.status === "OVERDUE" || isPartial;
  const isPaid = bill.status === "PAID" || isPartial;
  const isLinkUpdating = Boolean(
    bill.stale_payment_link ||
      bill.payment_link_state === "updating" ||
      bill.payment_link_state === "stale" ||
      bill.payment_link_state === "cancelling" ||
      bill.payment_link_state === "cancel_failed",
  );
  const isLinkExpired = bill.payment_link_state === "expired";
  const cta = getPortalPaymentCta(bill.enabled_methods);
  const CtaIcon = cta.Icon;
  const remainingAmount = getPortalRemainingAmount(bill);

  const handleRequestLink = async () => {
    setRequestingLink(true);
    try {
      const res = await portalService.requestChargePaymentLink(bill.id);
      setRequestedAtLocal(res.link_reissue_requested_at);
      toast.success(
        res.already_requested
          ? "Já enviamos seu pedido recentemente. A imobiliária foi notificada."
          : "Novo link solicitado à imobiliária.",
      );
      onRefresh?.();
    } catch {
      toast.error("Não foi possível solicitar o novo link agora. Tente novamente.");
    } finally {
      setRequestingLink(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-3xl p-5 shadow-sm">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h3 className="text-title font-bold text-foreground">{bill.description || "Cobrança"}</h3>
          <p className="text-label text-muted-foreground mt-0.5">
            Vencimento: {formatISODateBR(bill.due_date)}
            {bill.agency_name ? ` · ${bill.agency_name}` : ""}
          </p>
        </div>
        <span
          className={clsx(
            "shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-caption font-semibold tracking-wide",
            STATUS_BADGE_CLASS[bill.status] ?? "bg-muted text-muted-foreground",
          )}
        >
          {STATUS_LABEL[bill.status] ?? bill.status}
        </span>
      </div>

      <MetricValue
        value={formatCurrencyBRL(isPartial ? remainingAmount : (Number.isFinite(bill.total_amount) ? bill.total_amount : bill.amount))}
        size="sm"
        wrapperClassName="mb-1"
        className="text-foreground"
      />
      {isPartial && (
        <p className="text-caption text-muted-foreground mb-3">
          De {formatCurrencyBRL(Number.isFinite(bill.total_amount) ? bill.total_amount : bill.amount)} no total
          {bill.paid_amount ? ` (já pago: ${formatCurrencyBRL(bill.paid_amount)})` : ""}
        </p>
      )}
      {!isPartial && <div className="mb-3" />}

      {shouldShowChargeBreakdown(bill) && (
        <PortalChargeBreakdown charge={bill} showDaysOverdue className="mb-4" />
      )}

      <div className="flex items-center gap-3 flex-wrap">
        {isOpen &&
          (isLinkUpdating || isLinkExpired ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-label font-medium text-status-warning">
                {isLinkExpired ? "Link expirado" : "Link em atualização"}
              </span>
              <Button
                variant="outline"
                size="sm"
                loading={requestingLink}
                disabled={inCooldown}
                onClick={() => void handleRequestLink()}
                className="h-9 rounded-xl gap-1.5 text-xs font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                {inCooldown ? "Novo link solicitado" : "Solicitar novo link"}
              </Button>
            </div>
          ) : bill.payment_url ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={() => openSafePaymentUrl(bill.payment_url!)}
                className="h-9 rounded-xl bg-status-ok hover:bg-status-ok/90 text-status-ok-foreground font-semibold text-xs gap-1.5"
              >
                <CtaIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {cta.label}
              </Button>
              {bill.payment_expires_at && !bill.payment_expires_at.startsWith("0001-") && (
                <span className="text-caption text-muted-foreground">
                  Válido até {formatISODateBR(bill.payment_expires_at)}
                </span>
              )}
            </div>
          ) : (
            <span className="text-label text-muted-foreground">
              Pague conforme as instruções da imobiliária.
            </span>
          ))}
        {isPaid && (
          <div className="flex flex-wrap items-center gap-2.5 w-full">
            {bill.payment_source === "gateway" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-status-ok-soft px-2.5 py-0.5 text-caption font-semibold text-status-ok">
                Confirmado online{bill.payment_provider ? ` · ${bill.payment_provider}` : ""}
              </span>
            )}
            {bill.payment_source === "manual" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-caption font-medium text-muted-foreground">
                Registrado pela imobiliária
              </span>
            )}
            <PDFDownloadButton
              url={"/client-portal/charges/" + bill.id + "/receipt"}
              filename={"recibo-" + bill.id + ".pdf"}
              label={isPartial ? "Baixar recibo parcial" : "Baixar recibo"}
              variant="ghost"
              size="sm"
            />
            {(() => {
              const safeReceipt = bill.psp_receipt_url
                ? safeExternalUrl(bill.psp_receipt_url, { allowRelative: false, httpsOnly: true })
                : null;
              if (!safeReceipt) return null;
              return (
                <a
                  href={safeReceipt}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1 rounded-md border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors"
                >
                  Comprovante do provedor
                  <ExternalLink aria-hidden="true" className="w-3.5 h-3.5" />
                </a>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}
