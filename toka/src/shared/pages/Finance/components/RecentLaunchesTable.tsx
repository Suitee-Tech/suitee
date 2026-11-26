import { Calendar, Search } from "lucide-react";
import { Button } from "../../../ui/button";
import { EmptyState } from "../../../ui/EmptyState";
import { formatCurrency, StatusBadge } from "../presentation";
import type { FilterAction } from "../state";

export function RecentLaunchesTable({
  recentLaunches,
  hasDateFilter,
  lancDateFrom,
  lancDateTo,
  filtersDispatch,
  navigate,
}: {
  recentLaunches: Array<{ id: string; description: string; contractLabel: string; date: string; value: number; status: string; client: string }>;
  hasDateFilter: boolean;
  lancDateFrom: string;
  lancDateTo: string;
  filtersDispatch: React.Dispatch<FilterAction>;
  navigate: (path: string) => void;
}) {
  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 className="font-bold text-foreground">Registros gerados</h3>
          <span className="px-2 py-0.5 bg-muted text-muted-foreground text-micro font-bold rounded-full border border-border">
            {recentLaunches.length}
          </span>
          {!hasDateFilter && <span className="text-micro text-muted-foreground">Últimos 5</span>}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
            <input
              type="date"
              value={lancDateFrom}
              onChange={(e) =>
                filtersDispatch({ type: "SET_LANC_DATE_FROM", value: e.target.value })
              }
              className="px-2.5 py-1.5 bg-muted border border-border rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              placeholder="De"
            />
            <span className="text-xs text-muted-foreground">ate</span>
            <input
              type="date"
              value={lancDateTo}
              onChange={(e) =>
                filtersDispatch({ type: "SET_LANC_DATE_TO", value: e.target.value })
              }
              className="px-2.5 py-1.5 bg-muted border border-border rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              placeholder="Ate"
            />
          </div>
          {hasDateFilter && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => filtersDispatch({ type: "CLEAR_LANC_DATE" })}
              className="text-status-critical hover:text-status-critical hover:bg-status-critical-soft"
            >
              Limpar
            </Button>
          )}
          <Button variant="link" size="sm" onClick={() => navigate("/financeiro/cobrancas")}>
            Ver todos
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-150">
          <thead>
            <tr className="bg-muted border-b border-border text-micro font-bold text-muted-foreground uppercase tracking-wider">
              <th className="px-6 py-3">ID</th>
              <th className="px-6 py-3">Descrição</th>
              <th className="px-6 py-3">Contrato</th>
              <th className="px-6 py-3">Data</th>
              <th className="px-6 py-3 text-right">Valor</th>
              <th className="px-6 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {recentLaunches.map((tx) => (
              <tr key={tx.id} className="hover:bg-muted/50 transition-colors">
                <td className="px-6 py-3">
                  <span className="text-micro font-mono font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border">
                    {tx.id}
                  </span>
                </td>
                <td className="px-6 py-3 text-sm text-foreground">{tx.description}</td>
                <td className="px-6 py-3 text-sm text-muted-foreground">{tx.contractLabel}</td>
                <td className="px-6 py-3 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-muted-foreground" /> {tx.date}
                  </span>
                </td>
                <td className="px-6 py-3 text-sm font-bold text-right">
                  <span className={tx.value < 0 ? "text-status-critical" : "text-foreground"}>
                    {tx.value < 0 ? "-" : ""}
                    {formatCurrency(tx.value)}
                  </span>
                </td>
                <td className="px-6 py-3">
                  <StatusBadge status={tx.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {recentLaunches.length === 0 && (
          <EmptyState
            icon={Search}
            message={
              hasDateFilter
                ? "Nenhum lançamento encontrado no período selecionado."
                : "Nenhum lançamento registrado ainda."
            }
            className="border-none bg-transparent my-6"
          />
        )}
      </div>
    </div>
  );
}
