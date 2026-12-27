import { useCallback, useMemo, useState } from 'react';
import { Loader2, BarChart3 } from 'lucide-react';
import { useFinancialRead } from '../hooks/useFinancialRead';
import { FinanceLoadError } from '../components/finance/FinanceLoadError';
import { Card } from '../ui/card';
import { DatePicker } from '../ui/date-picker';
import { PageHeader } from '../ui/page-header';
import { KpisCards } from '../components/finance/KpisCards';
import { FinancialPositionCard } from '../components/finance/FinancialPositionCard';
import { DRETable } from '../components/finance/DRETable';
import { CashflowChart } from '../components/finance/CashflowChart';
import { OwnerStatementPanel } from '../components/finance/OwnerStatementPanel';
import { useLeadsContext } from '../context/LeadsContext';
import {
  financialReportService,
  type DREReport,
  type CashFlowReport,
  type CashFlowGranularity,
  type GuaranteeCommissionsReport,
  type KPIs,
} from '../services/financialReport.service';
import { NativeSelect } from "../ui/native-select";
import { formatGuaranteeTypeLabel } from '../components/contracts/ContractGuaranteeCard';
import { formatDateISOBRT, formatMoneyBR, monthStartISOBRT, yearStartISOBRT } from '../utils/format';

type PeriodPreset = 'month' | 'last3' | 'year' | 'custom';

function presetRange(preset: PeriodPreset): { from: string; to: string } {
  const now = new Date();
  const to = formatDateISOBRT(now);
  if (preset === 'month') {
    return { from: monthStartISOBRT(0, now), to };
  }
  if (preset === 'last3') {
    return { from: monthStartISOBRT(2, now), to };
  }
  if (preset === 'year') {
    return { from: yearStartISOBRT(now), to };
  }
  return { from: '', to };
}

interface FinanceDashboardProps {
  embedded?: boolean;
}

export default function FinanceDashboard({ embedded = false }: FinanceDashboardProps) {
  const { leads } = useLeadsContext();
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [granularity, setGranularity] = useState<CashFlowGranularity>('day');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const range = useMemo(() => {
    if (preset === 'custom') {
      return { from: customFrom, to: customTo || formatDateISOBRT() };
    }
    return presetRange(preset);
  }, [preset, customFrom, customTo]);

  const validation = !range.from ? 'Selecione a data inicial.'
    : range.from > range.to ? 'A data final deve ser igual ou posterior à inicial.' : '';
  const loadKpis = useCallback(() => financialReportService.kpis(), []);
  const position = useFinancialRead<KPIs>('position', loadKpis);
  const loadPeriod = useCallback(async () => {
    const [dre, cashflow, guaranteeCommissions] = await Promise.all([
      financialReportService.dre(range),
      financialReportService.cashflow(range, granularity),
      financialReportService.guaranteeCommissions(range).catch(() => null),
    ]);
    return { dre, cashflow, guaranteeCommissions };
  }, [range, granularity]);
  const period = useFinancialRead<{
    dre: DREReport;
    cashflow: CashFlowReport;
    guaranteeCommissions: GuaranteeCommissionsReport | null;
  }>(`${range.from}/${range.to}/${granularity}`, loadPeriod, !validation);

  return (
    <div className={embedded ? "space-y-6" : "p-4 sm:p-6 max-w-7xl mx-auto space-y-6"}>
      {!embedded && (
        <PageHeader
          as="h1"
          icon={<BarChart3 className="w-6 h-6" />}
          title="Painel financeiro"
          description="Posição de caixa, obrigações, resultado econômico e movimentação financeira por período."
        />
      )}

      <section className="space-y-3" aria-labelledby="current-position-title">
        <div>
          <h3 id="current-position-title" className="text-sm font-bold text-foreground">Posição atual</h3>
          <p className="text-xs text-muted-foreground">Saldos e pendências no momento da consulta; estes indicadores não mudam com o período abaixo.</p>
        </div>
        {position.error ? <FinanceLoadError message={position.error} onRetry={position.retry} /> : <>
          <KpisCards data={position.data ?? null} loading={position.loading} />
          <FinancialPositionCard data={position.data ?? null} loading={position.loading} />
        </>}
      </section>

      <section className="space-y-3" aria-labelledby="period-performance-title">
        <div>
          <h3 id="period-performance-title" className="text-sm font-bold text-foreground">Desempenho no período</h3>
          <p className="text-xs text-muted-foreground">A DRE considera somente resultado próprio; o fluxo mostra toda movimentação de caixa, inclusive recursos de terceiros. A granularidade afeta somente o gráfico.</p>
        </div>
      <Card className="p-4">
        <div className="flex items-center flex-wrap gap-2">
          {(
            [
              { id: 'month', label: 'Mês atual' },
              { id: 'last3', label: 'Últimos 3 meses' },
              { id: 'year', label: 'Ano atual' },
              { id: 'custom', label: 'Período personalizado' },
            ] as { id: PeriodPreset; label: string }[]
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => setPreset(p.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                preset === p.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              }`}
            >
              {p.label}
            </button>
          ))}
          {preset === 'custom' && (
            <div className="flex items-center gap-2 ml-2">
              <DatePicker
                aria-label="Data inicial"
                compact
                value={customFrom}
                onChange={setCustomFrom}
                className="w-[148px]"
              />
              <span className="text-xs text-muted-foreground">até</span>
              <DatePicker
                aria-label="Data final"
                compact
                min={customFrom || undefined}
                value={customTo}
                onChange={setCustomTo}
                className="w-[148px]"
              />
            </div>
          )}
          <div className="flex items-center gap-2 ml-auto shrink-0">
            <label htmlFor="cashflow-granularity" className="text-xs text-muted-foreground whitespace-nowrap">
              Granularidade:
            </label>
            <NativeSelect
              id="cashflow-granularity"
              aria-label="Granularidade"
              value={granularity}
              onChange={(e) => setGranularity(e.target.value as CashFlowGranularity)}
              className="w-auto px-3 py-1.5 bg-card border border-border rounded-xl text-xs"
              wrapperClassName="w-auto shrink-0"
            >
              <option value="day">Diária</option>
              <option value="week">Semanal</option>
              <option value="month">Mensal</option>
            </NativeSelect>
          </div>
        </div>
      </Card>

      {validation ? <p role="alert" className="text-sm text-status-critical">{validation}</p> : period.error ? (
        <FinanceLoadError message={period.error} onRetry={period.retry} />
      ) : period.loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <DRETable data={period.data?.dre ?? null} />
            <CashflowChart data={period.data?.cashflow ?? null} />
          </div>
          {period.data?.guaranteeCommissions && (
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-foreground">
                    Comissões acessórias de garantias (conta 3.1.05)
                  </h4>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Receita própria sobre garantias assinadas/ativas, apurada fora da taxa de administração (3.1.02) e fora do Grupo 99.03. Valores pagos diretamente pela seguradora/garantidora não entram no caixa do boleto de aluguel.
                  </p>
                </div>
                <div className="text-right">
                  <span className="block text-lg font-bold tabular-nums text-status-success">
                    {formatMoneyBR((period.data.guaranteeCommissions.total_cents ?? 0) / 100)}
                  </span>
                  <span className="text-caption text-muted-foreground">
                    {period.data.guaranteeCommissions.contracts_count ||
                      (period.data.guaranteeCommissions.rows ?? []).reduce(
                        (sum, r) => sum + (r.contracts_count ?? 0),
                        0,
                      )}{' '}
                    contrato(s)
                  </span>
                </div>
              </div>
              {(period.data.guaranteeCommissions.rows?.length ?? 0) > 0 ? (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border text-left text-muted-foreground">
                        <th className="py-2 pr-3 font-semibold">Modalidade</th>
                        <th className="py-2 pr-3 font-semibold">Seguradora / Garantidora</th>
                        <th className="py-2 pr-3 font-semibold">Tipo</th>
                        <th className="py-2 pr-3 text-right font-semibold">Contratos</th>
                        <th className="py-2 text-right font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {period.data.guaranteeCommissions.rows.map((row, idx) => (
                        <tr key={`${row.guarantee_type}-${row.provider_name}-${row.commission_kind}-${idx}`}>
                          <td className="py-2 pr-3 font-medium text-foreground">
                            {formatGuaranteeTypeLabel(row.guarantee_type)}
                          </td>
                          <td className="py-2 pr-3 text-muted-foreground">{row.provider_name}</td>
                          <td className="py-2 pr-3 text-muted-foreground">
                            {row.commission_kind === 'UPFRONT'
                              ? 'À vista / emissão'
                              : row.commission_kind === 'RECURRING'
                                ? 'Recorrente'
                                : row.commission_kind}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums text-muted-foreground">{row.contracts_count}</td>
                          <td className="py-2 text-right font-semibold tabular-nums text-foreground">
                            {formatMoneyBR((row.total_cents ?? 0) / 100)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  Nenhuma comissão acessória de garantia registrada no período selecionado.
                </p>
              )}
            </Card>
          )}
        </div>
      )}
      </section>

      <OwnerStatementPanel owners={leads} />
    </div>
  );
}
