/**
 * BillCard — card de uma cobrança individual no portal financeiro.
 *
 * Extrai o JSX de cobrança que estava inline em PortalFinance.tsx.
 * Wave XXVI.
 */
import { clsx } from "clsx";
import { QrCode, Barcode } from "lucide-react";
import type { PortalCharge } from "../../services/portal.service";
import { formatISODateBR } from "../../../../shared/utils/format";
import { Button } from "../../../../shared/ui/button";
import { MetricValue } from "../../../../shared/ui/metric-value";
import { PDFDownloadButton } from "../PDFDownloadButton";
import { PortalChargeBreakdown, shouldShowChargeBreakdown } from "../PortalChargeBreakdown";
import { openSafeExternalUrl } from "../../../../shared/utils/sanitizeHtmlUrl";

function formatCurrencyBRL(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function openPayment(paymentUrl: string): void {
  openSafeExternalUrl(paymentUrl, { allowRelative: false });
}

const STATUS_LABEL: Record<string, string> = {
  OVERDUE: "Vencida",
  PENDING: "Em aberto",
  PAID: "Pago",
  PARTIALLY_PAID: "Pago parcial",
};

interface BillCardProps {
  bill: PortalCharge;
}

export function BillCard({ bill }: BillCardProps) {
  const isOpen = bill.status === "PENDING" || bill.status === "OVERDUE";
  const isPaid = bill.status === "PAID" || bill.status === "PARTIALLY_PAID";

  return (
    <div className="bg-card border border-border rounded-3xl p-5 shadow-sm">
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="text-title font-bold text-foreground">{bill.description || "Cobrança"}</h3>
          <p className="text-label text-muted-foreground mt-0.5">
            Vencimento: {formatISODateBR(bill.due_date)}
          </p>
        </div>
        <span
          className={clsx(
            "px-2.5 py-1 rounded-full text-caption font-semibold tracking-wide",
            bill.status === "OVERDUE"
              ? "bg-status-critical-soft text-status-critical"
              : bill.status === "PENDING"
                ? "bg-muted text-muted-foreground"
                : "bg-status-ok-soft text-status-ok",
          )}
        >
          {STATUS_LABEL[bill.status] ?? bill.status}
        </span>
      </div>

      <MetricValue
        value={formatCurrencyBRL(Number.isFinite(bill.total_amount) ? bill.total_amount : bill.amount)}
        size="sm"
        wrapperClassName="mb-4"
        className="text-foreground"
      />

      {shouldShowChargeBreakdown(bill) && (
        <PortalChargeBreakdown charge={bill} showDaysOverdue className="mb-4" />
      )}

      <div className="flex items-center gap-4 flex-wrap">
        {isOpen &&
          (bill.payment_url ? (
            <>
              <Button
                onClick={() => openPayment(bill.payment_url!)}
                className="h-9 rounded-xl bg-status-ok hover:bg-status-ok/90 text-white font-semibold text-xs gap-1.5"
              >
                <QrCode className="w-3.5 h-3.5" />
                Pagar via PIX
              </Button>
              <Button
                onClick={() => openPayment(bill.payment_url!)}
                variant="outline"
                size="sm"
                className="h-9 rounded-xl gap-1.5 text-xs font-semibold"
              >
                <Barcode className="w-3.5 h-3.5" />
                2ª via
              </Button>
            </>
          ) : (
            <span className="text-label text-muted-foreground">
              Pague conforme as instruções da imobiliária.
            </span>
          ))}
        {isPaid && (
          <PDFDownloadButton
            url={"/client-portal/charges/" + bill.id + "/receipt"}
            filename={"recibo-" + bill.id + ".pdf"}
            label="Baixar recibo"
            variant="ghost"
            size="sm"
          />
        )}
      </div>
    </div>
  );
}
