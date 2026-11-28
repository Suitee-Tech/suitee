import { useMemo } from "react";
import { type PortalTransfer } from "../../services/portal.service";
import { formatCurrencyBRL } from "./repassesHelpers";

export function SummaryCard({ transfers }: { transfers: PortalTransfer[] }) {
  const totals = useMemo(() => {
    let processed = 0;
    let processedCount = 0;
    let pending = 0;
    let pendingCount = 0;
    for (const t of transfers) {
      if (t.status === "PROCESSED") {
        processed += t.net_amount;
        processedCount++;
      } else if (t.status === "PENDING" || t.status === "APPROVED") {
        pending += t.net_amount;
        pendingCount++;
      }
    }
    return { processed, processedCount, pending, pendingCount };
  }, [transfers]);

  return (
    <div className="bg-foreground rounded-3xl p-6 shadow-md text-white">
      <p className="text-label text-muted-foreground/70 font-medium mb-1">Total recebido (filtro atual)</p>
      <h2 className="text-[36px] font-bold tracking-tight leading-tight mb-1">{formatCurrencyBRL(totals.processed)}</h2>
      <p className="text-sm text-muted-foreground/70">
        {totals.processedCount} repasse{totals.processedCount === 1 ? "" : "s"} processado
        {totals.processedCount === 1 ? "" : "s"}
        {totals.pendingCount > 0 && (
          <>
            {" · "}
            <span className="text-status-warning">
              {formatCurrencyBRL(totals.pending)} pendente em {totals.pendingCount} repasse
              {totals.pendingCount === 1 ? "" : "s"}
            </span>
          </>
        )}
      </p>
    </div>
  );
}
