import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, BarChart3 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '../ui/card';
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
  type KPIs,
} from '../services/financialReport.service';

type PeriodPreset = 'month' | 'last3' | 'year' | 'custom';

function presetRange(preset: PeriodPreset): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (preset === 'month') {
    const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    return { from, to };
  }
  if (preset === 'last3') {
    const from = new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString().slice(0, 10);
    return { from, to };
  }
  if (preset === 'year') {
    const from = new Date(now.getFullYear(), 0, 1).toISOString().slice(0, 10);
    return { from, to };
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

  const [kpis, setKpis] = useState<KPIs | null>(null);
  const [dre, setDre] = useState<DREReport | null>(null);
  const [cashflow, setCashflow] = useState<CashFlowReport | null>(null);
  const [kpisLoading, setKpisLoading] = useState(true);
  const [periodLoading, setPeriodLoading] = useState(true);

  const range = useMemo(() => {
    if (preset === 'custom') {
      return { from: customFrom, to: customTo || new Date().toISOString().slice(0, 10) };
    }
    return presetRange(preset);
  }, [preset, customFrom, customTo]);

  useEffect(() => {
    let active = true;
    setKpisLoading(true);
    financialReportService.kpis()
      .then((result) => {
        if (active) setKpis(result);
      })
      .catch((err) => {
        console.error(err);
        if (active) toast.error('Erro ao carregar a posição financeira atual.');
      })
      .finally(() => {
        if (active) setKpisLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshPeriod = useCallback(async () => {
    if (preset === 'custom' && !customFrom) return;
    setPeriodLoading(true);
    try {
      const [d, c] = await Promise.all([
        financialReportService.dre(range),
        financialReportService.cashflow(range, granularity),
      ]);
      setDre(d);
      setCashflow(c);
    } catch (err) {
      console.error(err);
      toast.error('Erro ao carregar dashboard financeiro.');
    } finally {
      setPeriodLoading(false);
    }
  }, [customFrom, granularity, preset, range]);

  useEffect(() => {
    refreshPeriod();
  }, [refreshPeriod]);

  return (
    <div className={embedded ? "space-y-4" : "p-6 max-w-7xl mx-auto space-y-6"}>
      <div className="flex items-start justify-between gap-4">
        <div>
          {embedded ? (
            <h2 className="text-xl font-bold flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-primary-600" />
              Visão geral
            </h2>
          ) : (
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-primary-600" />
              Dashboard financeiro
            </h1>
          )}
          <p className="text-sm text-muted-foreground mt-1">
            Posição de caixa, obrigações, resultado econômico e movimentação financeira por período.
          </p>
        </div>
      </div>

      <section className="space-y-3" aria-labelledby="current-position-title">
        <div>
          <h3 id="current-position-title" className="text-sm font-bold text-foreground">Posição atual</h3>
          <p className="text-xs text-muted-foreground">Saldos e pendências no momento da consulta; estes indicadores não mudam com o período abaixo.</p>
        </div>
        <KpisCards data={kpis} loading={kpisLoading} />
        <FinancialPositionCard data={kpis} loading={kpisLoading} />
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
              { id: 'custom', label: 'Período custom' },
            ] as { id: PeriodPreset; label: string }[]
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                preset === p.id
                  ? 'bg-primary-600 text-white'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              }`}
            >
              {p.label}
            </button>
          ))}
          {preset === 'custom' && (
            <div className="flex items-center gap-2 ml-2">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-3 py-1.5 bg-card border border-border rounded-xl text-xs"
              />
              <span className="text-xs text-muted-foreground">até</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-3 py-1.5 bg-card border border-border rounded-xl text-xs"
              />
            </div>
          )}
          <div className="flex-1" />
          <span className="text-xs text-muted-foreground">Granularidade:</span>
          <select
            value={granularity}
            onChange={(e) => setGranularity(e.target.value as CashFlowGranularity)}
            className="px-3 py-1.5 bg-card border border-border rounded-xl text-xs"
          >
            <option value="day">Diária</option>
            <option value="week">Semanal</option>
            <option value="month">Mensal</option>
          </select>
        </div>
      </Card>

      {periodLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <DRETable data={dre} />
          <CashflowChart data={cashflow} />
        </div>
      )}
      </section>

      <OwnerStatementPanel owners={leads} />
    </div>
  );
}
