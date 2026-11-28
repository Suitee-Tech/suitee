import { type PortalTransfer, type PortalTransferStatus } from "../../services/portal.service";

export function formatCurrencyBRL(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatReferenceMonth(yyyymm: string): string {
  const [y, m] = yyyymm.split("-");
  const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const idx = parseInt(m, 10) - 1;
  if (idx >= 0 && idx < 12 && y) return months[idx] + "/" + y;
  return yyyymm;
}

export const STATUS_LABEL: Record<PortalTransferStatus, { label: string; tone: "warn" | "ok" | "fail" }> = {
  PENDING: { label: "Pendente", tone: "warn" },
  APPROVED: { label: "Aprovado", tone: "warn" },
  PROCESSED: { label: "Recebido", tone: "ok" },
  FAILED: { label: "Falhou", tone: "fail" },
  CANCELLED: { label: "Cancelado", tone: "fail" },
};

/** Intermediação descontada neste repasse (0 quando não se aplica). */
export function intermediationAmount(transfer: PortalTransfer): number {
  return (transfer.economic_breakdown?.intermediation_revenue_cents ?? 0) / 100;
}

export function intermediationCommissionFunded(transfer: PortalTransfer): number {
  return (transfer.economic_breakdown?.commission_funded_cents ?? 0) / 100;
}
