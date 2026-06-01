import { TrendingUp, TrendingDown, AlertTriangle, FileText, Users, DollarSign } from 'lucide-react';
import { Card } from '../../ui/card';
import { formatMoneyBR } from '../../utils/format';
import type { KPIs } from '../../services/financialReport.service';

const centsToReais = (v: number) => (typeof v === 'number' ? v / 100 : 0);

interface KpisCardsProps {
  data: KPIs | null;
  loading?: boolean;
}

export function KpisCards({ data, loading }: KpisCardsProps) {
  if (loading || !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <Card key={i} className="p-4 animate-pulse">
            <div className="h-3 w-24 bg-muted rounded mb-3" />
            <div className="h-6 w-32 bg-muted rounded" />
          </Card>
        ))}
      </div>
    );
  }

  const cards = [
    {
      label: 'Receita do mês',
      value: formatMoneyBR(centsToReais(data.revenue_month_cents)),
      icon: TrendingUp,
      tone: 'text-status-success',
    },
    {
      label: 'Receita últimos 30d',
      value: formatMoneyBR(centsToReais(data.revenue_last_30_cents)),
      icon: DollarSign,
      tone: 'text-primary-600',
    },
    {
      label: 'A receber',
      value: formatMoneyBR(centsToReais(data.receivable_cents)),
      icon: FileText,
      tone: 'text-status-info',
    },
    {
      label: 'Em atraso',
      value: formatMoneyBR(centsToReais(data.overdue_cents)),
      subtitle: `${data.overdue_count} cobrança${data.overdue_count === 1 ? '' : 's'}`,
      icon: AlertTriangle,
      tone: 'text-status-critical',
    },
    {
      label: 'Inadimplência',
      value: `${data.delinquency_pct.toFixed(1)}%`,
      icon: TrendingDown,
      tone: 'text-status-warning',
    },
    {
      label: 'Ticket médio',
      value: formatMoneyBR(centsToReais(data.average_ticket_cents)),
      icon: DollarSign,
      tone: 'text-foreground',
    },
    {
      label: 'Contratos ativos',
      value: String(data.active_contract_count),
      icon: Users,
      tone: 'text-foreground',
    },
    {
      label: 'Comissão paga (mês)',
      value: formatMoneyBR(centsToReais(data.commission_paid_month_cents)),
      icon: DollarSign,
      tone: 'text-primary-600',
    },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
      {cards.map(({ label, value, subtitle, icon: Icon, tone }) => (
        <Card key={label} className="p-4 hover:border-border/80 transition-colors">
          <div className="flex items-start justify-between mb-2">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">
              {label}
            </p>
            <Icon className={`w-4 h-4 ${tone}`} />
          </div>
          <p className="text-xl font-bold text-foreground">{value}</p>
          {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
        </Card>
      ))}
    </div>
  );
}

