import { AlertCircle, Phone, Shield, Gavel, TrendingUp, Clock, RefreshCw } from 'lucide-react';
import type { DelinquencyDashboard } from '../../services/delinquency.service';
import { Button } from '../../ui/button';
import { MetricValue } from '../../ui/metric-value';
import { formatCurrencyBRL } from '../../utils/format';
import { formatMetric, formatPercent } from './delinquencyUi';

/**
 * KPIs de inadimplência. TODOS os números vêm de `GET /delinquency/dashboard`
 * (stats + collection_stats + aging_report) — nenhum é somado a partir da lista
 * paginada, então busca e troca de página não mexem no valor exibido.
 * Métrica ausente vira "—": a tela nunca inventa zero.
 */
export function DelinquencyKpis({
  dashboard,
  loading,
  error,
  onReload,
}: {
  dashboard: DelinquencyDashboard;
  loading: boolean;
  error: string | null;
  onReload: () => void;
}) {
  const stats = dashboard.stats;
  const collectionStats = dashboard.collection_stats;
  const aging = dashboard.aging_report ?? [];

  const cards = [
    {
      label: 'Total em Atraso',
      icon: AlertCircle,
      value: formatMetric(stats?.total_debt_amount, true),
      hint: `${formatMetric(stats?.total_overdue)} cobrança(s) em atraso`,
    },
    {
      label: 'Em Cobrança',
      icon: Phone,
      value: formatMetric(collectionStats?.active),
      hint: `${formatMetric(stats?.average_days_overdue)} dias em média`,
    },
    {
      label: 'Garantias Acionadas',
      icon: Shield,
      value: formatMetric(collectionStats?.guarantee_activated),
      hint: `${formatMetric(collectionStats?.negotiated)} negociado(s)`,
    },
    {
      label: 'Processos Judiciais',
      icon: Gavel,
      value: formatMetric(collectionStats?.judicial),
      hint: `${formatMetric(collectionStats?.resolved)} resolvido(s)`,
    },
  ];

  return (
    <section aria-label="Indicadores de inadimplência" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <TrendingUp className="w-4 h-4" />
          <span>
            Recuperação: <strong className="text-foreground">{formatPercent(stats?.recovery_rate)}</strong>
            {stats ? ` · Ticket médio ${formatCurrencyBRL(stats.average_debt_amount)}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {error && (
            <span className="text-sm text-status-critical" role="status">
              {error}
            </span>
          )}
          <Button variant="outline" size="sm" onClick={onReload} loading={loading} loadingText="Atualizando...">
            <RefreshCw className="w-4 h-4" /> Atualizar indicadores
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((card) => (
          <div key={card.label} className="min-w-0 bg-card p-5 rounded-xl border border-border shadow-sm flex flex-col gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                <card.icon className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              </div>
              <span className="text-xs font-medium text-muted-foreground truncate">{card.label}</span>
            </div>
            {loading ? (
              <h2 className="text-2xl font-bold text-foreground tabular-nums">
                <span className="inline-block h-7 w-24 animate-pulse rounded-md bg-muted align-middle" aria-label={`Carregando ${card.label}`} />
              </h2>
            ) : (
              <MetricValue as="h2" value={card.value} size="lg" className="text-foreground" />
            )}
            <p className="text-xs text-muted-foreground">
              {loading ? (
                <span className="inline-block h-3.5 w-32 animate-pulse rounded bg-muted" />
              ) : (
                card.hint
              )}
            </p>
          </div>
        ))}
      </div>

      <div className="bg-card rounded-xl border border-border shadow-sm p-5">
        <div className="flex items-center gap-2 mb-4">
          <Clock className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <h3 className="text-sm font-bold text-foreground">Faixas de atraso da carteira</h3>
        </div>
        {aging.length === 0 ? (
          loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Carregando faixas de atraso">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="bg-muted/50 border border-border rounded-xl p-4 space-y-2 animate-pulse">
                  <div className="h-3 w-20 rounded bg-muted" />
                  <div className="h-6 w-12 rounded bg-muted" />
                  <div className="h-3 w-24 rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sem faixas de atraso retornadas pelo servidor.
            </p>
          )
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {aging.map((bucket) => (
              <div key={`${bucket.label}-${bucket.min_days}`} className="bg-muted/60 border border-border rounded-xl p-4">
                <p className="text-xs font-medium text-muted-foreground">
                  {bucket.label} dias
                </p>
                <p className="text-xl font-bold text-foreground mt-1">{formatMetric(bucket.count)}</p>
                <p className="text-xs text-muted-foreground mt-1">{formatCurrencyBRL(bucket.total_debt)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
