import { ArrowRight, Minus, TrendingDown, TrendingUp } from "lucide-react";
import {
  computePriceHistorySummary,
  formatSignedCurrencyDelta,
  formatSignedPctDelta,
  safeDateMs,
  type PriceKindSummary,
} from "../../lib/properties/resources";
import type { PriceHistoryEntryDTO } from "../../services/property.service";
import { Badge } from "../../ui/badge";
import { EmptyState } from "../../ui/EmptyState";
import { LoadError } from "../../ui/load-error";
import { Skeleton } from "../../ui/skeleton";
import { formatCurrencyBRL0, formatTimestampBR } from "../../utils/format";

interface PropertyPriceHistoryCardProps {
  priceHistory?: PriceHistoryEntryDTO[];
  salePrice?: number;
  saleOriginalPrice?: number;
  rentPrice?: number;
  rentOriginalPrice?: number;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

const SOURCE_LABELS: Record<string, string> = {
  initial: "Cadastro inicial",
  captacao: "Captação",
  captação: "Captação",
  create: "Cadastro inicial",
  update: "Atualização",
  backfill: "Registro anterior",
  manual: "Ajuste manual",
};

function DeltaVisual({ amount, pct }: { amount: number; pct?: number | null }) {
  if (amount > 0) {
    return (
      <span className="inline-flex items-center gap-1 font-bold text-status-ok">
        <TrendingUp className="w-3.5 h-3.5 shrink-0" />
        {formatSignedCurrencyDelta(amount)}
        {pct !== undefined && pct !== null ? ` (${formatSignedPctDelta(pct)})` : ""}
      </span>
    );
  }
  if (amount < 0) {
    return (
      <span className="inline-flex items-center gap-1 font-bold text-status-critical">
        <TrendingDown className="w-3.5 h-3.5 shrink-0" />
        {formatSignedCurrencyDelta(amount)}
        {pct !== undefined && pct !== null ? ` (${formatSignedPctDelta(pct)})` : ""}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
      <Minus className="w-3.5 h-3.5 shrink-0" />
      Valor inicial
    </span>
  );
}

function PriceSummaryBox({ summary }: { summary: PriceKindSummary }) {
  const isSale = summary.kind === "sale";
  return (
    <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Badge variant={isSale ? "info" : "pending"}>{isSale ? "Venda" : "Locação"}</Badge>
        <span className="text-xs text-muted-foreground">
          {summary.entries.length > 0
            ? `${summary.entries.length} ${summary.entries.length === 1 ? "registro" : "registros"}`
            : "Valor único"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="text-caption uppercase tracking-wider text-muted-foreground font-bold">Inicial</p>
          <p className="text-base font-bold text-foreground">{formatCurrencyBRL0(summary.initialAmount)}</p>
        </div>
        <ArrowRight className="w-4 h-4 text-muted-foreground" />
        <div>
          <p className="text-caption uppercase tracking-wider text-muted-foreground font-bold">Atual</p>
          <p className="text-base font-bold text-foreground">{formatCurrencyBRL0(summary.currentAmount)}</p>
        </div>
      </div>

      <div className="pt-2 border-t border-border/70 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Variação acumulada:</span>
          {summary.totalDeltaAmount === 0 ? (
            <span className="font-semibold text-muted-foreground">Sem alteração</span>
          ) : (
            <DeltaVisual amount={summary.totalDeltaAmount} pct={summary.totalDeltaPct} />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Badge variant="success">
            Aumentos: +{formatCurrencyBRL0(summary.totalIncreasedAmount)} ({summary.increasesCount})
          </Badge>
          <Badge variant="critical">
            Reduções: -{formatCurrencyBRL0(summary.totalDecreasedAmount)} ({summary.decreasesCount})
          </Badge>
        </div>
      </div>
    </div>
  );
}

export function PropertyPriceHistoryCard({
  priceHistory = [],
  salePrice,
  saleOriginalPrice,
  rentPrice,
  rentOriginalPrice,
  loading,
  error,
  onRetry,
}: PropertyPriceHistoryCardProps) {
  const saleSummary = computePriceHistorySummary(priceHistory, "sale", salePrice, saleOriginalPrice);
  const rentSummary = computePriceHistorySummary(priceHistory, "rent", rentPrice, rentOriginalPrice);
  const summaries = [saleSummary, rentSummary].filter((s): s is PriceKindSummary => s !== null);

  const timelineEntries = priceHistory
    .slice()
    .sort((a, b) => safeDateMs(b.recorded_at) - safeDateMs(a.recorded_at));

  return (
    <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
      <div>
        <h3 className="text-sm font-bold text-foreground">Histórico de Preços e Variações</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Acompanhe o valor inicial de captação e quanto o preço de venda ou locação aumentou e reduziu ao longo do tempo.
        </p>
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : error && summaries.length === 0 ? (
        <LoadError
          title="Não foi possível carregar o histórico de preços"
          description="Falha ao consultar as alterações de valor deste imóvel."
          onRetry={onRetry}
        />
      ) : summaries.length === 0 ? (
        <EmptyState
          icon={TrendingUp}
          title="Sem alterações de preço registradas"
          message="Quando um preço de venda ou locação for definido ou atualizado, a variação aparecerá aqui."
          className="p-6"
        />
      ) : (
        <>
          <div className={`grid grid-cols-1 ${summaries.length > 1 ? "md:grid-cols-2" : ""} gap-4`}>
            {summaries.map((summary) => (
              <PriceSummaryBox key={summary.kind} summary={summary} />
            ))}
          </div>

          {error ? (
            <LoadError
              title="Histórico detalhado indisponível"
              description="Exibindo resumo atual do imóvel enquanto a linha do tempo falhou ao carregar."
              onRetry={onRetry}
            />
          ) : null}

          {timelineEntries.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left border-collapse text-xs">
                <caption className="sr-only">Histórico cronológico de preços do imóvel</caption>
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-muted-foreground uppercase tracking-wider text-caption">
                    <th scope="col" className="py-2.5 px-3 font-bold">Data</th>
                    <th scope="col" className="py-2.5 px-3 font-bold">Modalidade</th>
                    <th scope="col" className="py-2.5 px-3 font-bold">Valor Anterior</th>
                    <th scope="col" className="py-2.5 px-3 font-bold">Novo Valor</th>
                    <th scope="col" className="py-2.5 px-3 font-bold">Aumento / Redução</th>
                    <th scope="col" className="py-2.5 px-3 font-bold">Responsável</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {timelineEntries.map((entry) => {
                    const hasPrev =
                      entry.previous_amount !== undefined &&
                      entry.previous_amount !== null &&
                      entry.previous_amount > 0;
                    return (
                      <tr key={entry.id} className="hover:bg-muted/20">
                        <td className="py-3 px-3 whitespace-nowrap text-muted-foreground">
                          {formatTimestampBR(entry.recorded_at) || "—"}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <Badge variant={entry.price_kind === "sale" ? "info" : "pending"}>
                            {entry.price_kind === "sale" ? "Venda" : "Locação"}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-muted-foreground">
                          {hasPrev ? formatCurrencyBRL0(entry.previous_amount) : "Cadastro inicial"}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-bold text-foreground">
                          {formatCurrencyBRL0(entry.new_amount)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {hasPrev ? (
                            entry.delta_amount === 0 ? (
                              <span className="text-muted-foreground">Sem alteração</span>
                            ) : (
                              <DeltaVisual amount={entry.delta_amount} pct={entry.delta_pct} />
                            )
                          ) : (
                            <span className="text-muted-foreground">Valor inicial</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {entry.changed_by_name?.trim() || SOURCE_LABELS[entry.source] || entry.source}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
