import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import { Card } from '../../ui/card';
import { formatMoneyBR } from '../../utils/format';
import type { CashFlowReport } from '../../services/financialReport.service';

const centsToReais = (v: number) => (typeof v === 'number' ? v / 100 : 0);

interface CashflowChartProps {
  data: CashFlowReport | null;
  loading?: boolean;
}

export function CashflowChart({ data, loading }: CashflowChartProps) {
  if (loading || !data) {
    return (
      <Card className="p-6">
        <div className="h-4 w-32 bg-muted rounded mb-4 animate-pulse" />
        <div className="h-64 bg-muted/30 rounded animate-pulse" />
      </Card>
    );
  }

  const chartData = data.entries.map((e) => ({
    period: e.period,
    Entradas: centsToReais(e.inflow_cents),
    Saídas: centsToReais(e.outflow_cents),
    Resultado: centsToReais(e.net_cents),
  }));

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-base font-bold text-foreground">Fluxo de caixa</h3>
        <span className="text-xs text-muted-foreground capitalize">
          Granularidade: {data.granularity}
        </span>
      </div>
      <div className="h-64">
        {chartData.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
            Sem movimentação no período selecionado.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="period" tick={{ fontSize: 11 }} />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v) => formatMoneyBR(v, { withSymbol: false, fractionDigits: 0 })}
              />
              <Tooltip
                formatter={(value: number) => formatMoneyBR(value)}
                labelStyle={{ fontWeight: 'bold' }}
                contentStyle={{ fontSize: '12px' }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="Entradas" fill="#16a34a" />
              <Bar dataKey="Saídas" fill="#dc2626" />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}
