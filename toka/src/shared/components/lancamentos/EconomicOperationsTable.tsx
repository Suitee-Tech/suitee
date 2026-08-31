import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Crown,
  FileText,
  Home,
  Layers3,
  Wallet,
} from "lucide-react";
import { clsx } from "clsx";

import { formatMoneyBR } from "../../utils/format";
import { statusBadgeVariant, statusLabel } from "../../lib/lancamentos/status";
import type { EconomicOperation } from "../../lib/lancamentos/presentation";
import type { Lancamento, LancamentoKind } from "../../lib/lancamentos/types";

interface EconomicOperationsTableProps {
  operations: EconomicOperation[];
  onSelect: (lancamento: Lancamento) => void;
  isLoading?: boolean;
}

const KIND_META: Record<LancamentoKind, { label: string; icon: typeof FileText }> = {
  charge: { label: "Cobrança", icon: FileText },
  commission: { label: "Comissão", icon: Briefcase },
  transfer: { label: "Repasse", icon: Home },
  royalty: { label: "Royalty", icon: Crown },
  transaction: { label: "Caixa", icon: Wallet },
};

export function EconomicOperationsTable({ operations, onSelect, isLoading }: EconomicOperationsTableProps) {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const itemCount = useMemo(() => operations.reduce((total, operation) => total + operation.items.length, 0), [operations]);

  if (isLoading && operations.length === 0) {
    return <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Carregando operações…</div>;
  }

  if (operations.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
        <p className="text-sm font-bold text-foreground">Nenhuma operação encontrada</p>
        <p className="mt-1 text-xs text-muted-foreground">Ajuste os filtros ou aguarde a próxima sincronização.</p>
      </div>
    );
  }

  const toggle = (key: string) => {
    setExpandedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
        <span>{operations.length} {operations.length === 1 ? "operação econômica" : "operações econômicas"}</span>
        <span>{itemCount} linhas auditáveis · valores vinculados não devem ser somados entre si</span>
      </div>
      {operations.map((operation) => {
        const expanded = operation.items.length === 1 || expandedKeys.has(operation.key);
        const hasOverdue = operation.items.some((item) => item.status === "vencido");
        return (
          <article key={operation.key} className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <button
              type="button"
              onClick={() => operation.items.length === 1 ? onSelect(operation.primary) : toggle(operation.key)}
              className="w-full p-4 text-left transition-colors hover:bg-muted/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              aria-expanded={operation.items.length > 1 ? expanded : undefined}
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="mt-0.5 rounded-xl bg-primary-50 p-2 text-primary-700">
                    <Layers3 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-foreground" title={operation.title}>{operation.title}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground" title={operation.subtitle}>{operation.subtitle || "Origem operacional identificada"}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                        {operation.items.length} {operation.items.length === 1 ? "linha" : "linhas"}
                      </span>
                      {operation.divergenceCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-status-warning/30 bg-status-warning-soft px-2 py-0.5 text-[11px] font-bold text-status-warning">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" /> {operation.divergenceCount} para revisar
                        </span>
                      ) : hasOverdue ? (
                        <span className="rounded-full border border-status-critical/30 bg-status-critical-soft px-2 py-0.5 text-[11px] font-bold text-status-critical">Vencida</span>
                      ) : operation.openCount > 0 ? (
                        <span className="rounded-full border border-status-info/30 bg-status-info-soft px-2 py-0.5 text-[11px] font-bold text-status-info">
                          {operation.openCount} {operation.openCount === 1 ? "pendência" : "pendências"}
                        </span>
                      ) : (
                        <span className="rounded-full border border-status-ok/30 bg-status-ok-soft px-2 py-0.5 text-[11px] font-bold text-status-ok">Concluída</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-4 lg:justify-end">
                  <div className="text-left lg:text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {operation.breakdown ? "Valor da operação" : "Valor do lançamento"}
                    </p>
                    <p className="text-lg font-bold tabular-nums text-foreground">{formatMoneyBR(operation.amount, { withSymbol: true })}</p>
                  </div>
                  {operation.items.length > 1 ? (
                    <ChevronDown className={clsx("h-5 w-5 text-muted-foreground transition-transform", expanded && "rotate-180")} aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  )}
                </div>
              </div>

              {operation.breakdown && (
                <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3 sm:grid-cols-4">
                  <BreakdownValue label="Ao proprietário" value={operation.breakdown.ownerPayable} />
                  <BreakdownValue label="Comissões" value={operation.breakdown.commissionPayable} />
                  <BreakdownValue label="Parceiros" value={operation.breakdown.partnerPayable} />
                  <BreakdownValue label="Receita da imobiliária" value={operation.breakdown.agencyRevenue} accent />
                </div>
              )}
            </button>

            {expanded && operation.items.length > 1 && (
              <div className="border-t border-border bg-muted/15 px-3 py-2 sm:px-4">
                <p className="px-2 pb-2 pt-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Linhas vinculadas</p>
                <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                  {operation.items.map((item) => <OperationLine key={`${item.kind}:${item.id}`} item={item} onSelect={onSelect} />)}
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function BreakdownValue({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      <p className={clsx("truncate text-sm font-bold tabular-nums", accent ? "text-status-ok" : "text-foreground")}>
        {formatMoneyBR(value, { withSymbol: true })}
      </p>
    </div>
  );
}

function OperationLine({ item, onSelect }: { item: Lancamento; onSelect: (item: Lancamento) => void }) {
  const kind = KIND_META[item.kind];
  const Icon = kind.icon;
  const variant = statusBadgeVariant(item.status);
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/30 sm:grid-cols-[150px_minmax(0,1fr)_140px_130px_auto]"
    >
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
        <Icon className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" /> {kind.label}
      </span>
      <span className="hidden min-w-0 truncate text-sm text-foreground sm:block" title={item.counterparty.label}>{item.counterparty.label}</span>
      <span className="text-right text-sm font-bold tabular-nums text-foreground">{formatMoneyBR(item.amount, { withSymbol: true })}</span>
      <span className={clsx("hidden justify-self-start rounded-md border px-2 py-0.5 text-xs font-semibold sm:inline-flex", variant.bg, variant.text, variant.border)}>
        {statusLabel(item.status)}
      </span>
      <ChevronRight className="hidden h-4 w-4 text-muted-foreground sm:block" aria-hidden="true" />
      <span className="col-span-2 truncate text-xs text-muted-foreground sm:hidden">{item.counterparty.label} · {statusLabel(item.status)}</span>
    </button>
  );
}
