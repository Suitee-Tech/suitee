import { Download, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { type PortalTransfer } from "../../services/portal.service";
import { MetricValue } from "../../../../shared/ui/metric-value";
import { PDFDownloadButton } from "../PDFDownloadButton";
import {
  formatCurrencyBRL,
  formatReferenceMonth,
  STATUS_LABEL,
  intermediationAmount,
  intermediationCommissionFunded,
} from "./repassesHelpers";

export interface TransferCardProps {
  transfer: PortalTransfer;
  downloading: boolean;
  onDownload: () => void;
}

function BreakdownRow({ label, value, positive }: { label: string; value: number; positive?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={clsx("text-right font-medium tabular-nums", positive ? "text-status-ok" : "text-foreground")}>
        {value < 0 ? "-" : ""}
        {formatCurrencyBRL(Math.abs(value))}
      </dd>
    </>
  );
}

export function TransferCard({ transfer, downloading, onDownload }: TransferCardProps) {
  const statusCfg = STATUS_LABEL[transfer.status] || { label: transfer.status, tone: "warn" as const };
  const statusClass = {
    ok: "bg-status-ok-soft text-status-ok",
    warn: "bg-status-warning-soft text-status-warning",
    fail: "bg-status-critical-soft text-status-critical",
  }[statusCfg.tone];

  return (
    <div className="min-w-0 bg-card border border-border rounded-3xl p-5 shadow-sm">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h3 className="text-title font-bold text-foreground">{formatReferenceMonth(transfer.reference_month)}</h3>
          {(transfer.property_title || transfer.agency_name) && (
            <p className="text-label text-muted-foreground mt-0.5 truncate">
              {[transfer.property_title, transfer.agency_name].filter(Boolean).join(" · ")}
            </p>
          )}
          {transfer.processed_at && (
            <p className="text-label text-muted-foreground mt-0.5">
              Processado em {new Date(transfer.processed_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
            </p>
          )}
        </div>
        <span className={clsx("shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-caption font-semibold tracking-wide", statusClass)}>
          {statusCfg.label}
        </span>
      </div>

      <MetricValue value={formatCurrencyBRL(transfer.net_amount)} size="lg" className="text-foreground" />
      <p className="text-caption text-muted-foreground mb-3">Valor líquido</p>

      <dl className="grid grid-cols-2 gap-2 text-caption mb-4">
        <BreakdownRow
          label={transfer.economic_breakdown?.flow === "sale" ? "Valor da venda" : "Aluguel bruto"}
          value={transfer.gross_rent}
          positive
        />
        <BreakdownRow
          label={"Taxa adm (" + (Number.isFinite(transfer.admin_fee_percent) ? transfer.admin_fee_percent : 0).toFixed(1).replace(".", ",") + "%)"}
          value={-transfer.admin_fee_amount}
        />
        {intermediationAmount(transfer) > 0 && (
          <BreakdownRow label="Intermediação (comissão do 1º aluguel)" value={-intermediationAmount(transfer)} />
        )}
        {transfer.maintenance_deductions > 0 && <BreakdownRow label="Manutenções" value={-transfer.maintenance_deductions} />}
        {transfer.other_deductions > 0 && <BreakdownRow label="Outras deduções" value={-transfer.other_deductions} />}
        {(transfer.delinquency_held_cents ?? 0) > 0 && (
          <BreakdownRow label="Retido por inadimplência" value={-(transfer.delinquency_held_cents! / 100)} />
        )}
      </dl>

      {transfer.settlement_type === "settled_without_balance" && (
        <p className="text-caption text-muted-foreground mb-4">
          Este período foi encerrado sem saldo disponível para repasse.
        </p>
      )}

      {/* Sem esta nota o proprietário via "aluguel − taxa adm" e não fechava com
          o valor líquido: a comissão do primeiro aluguel é diluída nos
          primeiros meses e sai do próprio aluguel. */}
      {intermediationAmount(transfer) > 0 && (
        <p className="text-caption text-muted-foreground mb-4">
          A intermediação é descontada do próprio aluguel nos primeiros meses da locação
          {intermediationCommissionFunded(transfer) > 0
            ? "; " + formatCurrencyBRL(intermediationCommissionFunded(transfer)) + " foram para comissões de corretores."
            : "."}
        </p>
      )}

      <div className="space-y-2">
        {transfer.status === "PROCESSED" && (
          <button
            onClick={onDownload}
            disabled={downloading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-card border border-border hover:bg-muted text-sm font-bold text-foreground disabled:opacity-50 transition-colors"
          >
            {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Baixar comprovante PDF
          </button>
        )}
        {transfer.reference_month &&
          (() => {
            const [y, m] = transfer.reference_month.split("-");
            if (!y || !m) return null;
            const urlStr = "/client-portal/owner-statements?year=" + y + "&month=" + parseInt(m, 10) + "&format=pdf";
            const filenameStr = "demonstrativo-" + transfer.reference_month + ".pdf";
            const labelStr = "Demonstrativo de " + formatReferenceMonth(transfer.reference_month);
            return (
              <PDFDownloadButton
                url={urlStr}
                filename={filenameStr}
                label={labelStr}
                variant="outline"
                size="sm"
                className="w-full"
              />
            );
          })()}
      </div>
    </div>
  );
}
