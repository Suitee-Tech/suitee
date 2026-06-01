import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Card } from '../../ui/card';
import { formatMoneyBR } from '../../utils/format';
import type { DREReport } from '../../services/financialReport.service';

const centsToReais = (v: number) => (typeof v === 'number' ? v / 100 : 0);

interface DRETableProps {
  data: DREReport | null;
  loading?: boolean;
}

const REVENUE_LABELS: Record<string, string> = {
  RENT: 'Aluguel',
  SALE: 'Venda',
  CONDOMINIO: 'Condomínio',
  IPTU: 'IPTU',
  UTILITY: 'Utilidades (água, luz, gás)',
  MAINTENANCE: 'Manutenção',
  OTHER: 'Outros',
};

const EXPENSE_LABELS: Record<string, string> = {
  Comissão: 'Comissão',
  'Comissão Parceria': 'Comissão de parceria',
  Repasse: 'Repasse ao proprietário',
  Manutenção: 'Manutenção',
  OUTROS: 'Outros',
};

export function DRETable({ data, loading }: DRETableProps) {
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    revenue: true,
    expense: true,
  });

  if (loading || !data) {
    return (
      <Card className="p-6">
        <div className="h-4 w-32 bg-muted rounded mb-4 animate-pulse" />
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-6 bg-muted/50 rounded animate-pulse" />
          ))}
        </div>
      </Card>
    );
  }

  const revenueTotal = data.revenue.reduce((acc, r) => acc + r.total_cents, 0);
  const expenseTotal = data.expense.reduce((acc, r) => acc + r.total_cents, 0);

  const toggle = (key: string) => setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-base font-bold text-foreground">DRE simplificado</h3>
        <span className="text-xs text-muted-foreground">
          {data.from?.slice(0, 10)} → {data.to?.slice(0, 10)}
        </span>
      </div>

      <div className="space-y-1">
        <button
          type="button"
          onClick={() => toggle('revenue')}
          className="w-full flex items-center justify-between py-2 hover:bg-muted/50 rounded px-2 transition-colors"
        >
          <div className="flex items-center gap-2">
            <ChevronRight
              className={`w-4 h-4 transition-transform ${openSections.revenue ? 'rotate-90' : ''}`}
            />
            <span className="font-semibold text-sm">Receitas</span>
          </div>
          <span className="font-bold text-status-success">
            {formatMoneyBR(centsToReais(revenueTotal))}
          </span>
        </button>
        {openSections.revenue && (
          <div className="pl-8 py-1 space-y-1">
            {data.revenue.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">Nenhuma receita no período.</p>
            ) : (
              data.revenue.map((r) => (
                <div key={r.category} className="flex items-center justify-between text-sm py-1">
                  <span className="text-foreground">
                    {REVENUE_LABELS[r.category] || r.category}
                    <span className="text-muted-foreground ml-2 text-xs">({r.count})</span>
                  </span>
                  <span className="text-foreground">{formatMoneyBR(centsToReais(r.total_cents))}</span>
                </div>
              ))
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => toggle('expense')}
          className="w-full flex items-center justify-between py-2 hover:bg-muted/50 rounded px-2 transition-colors mt-2"
        >
          <div className="flex items-center gap-2">
            <ChevronRight
              className={`w-4 h-4 transition-transform ${openSections.expense ? 'rotate-90' : ''}`}
            />
            <span className="font-semibold text-sm">Despesas</span>
          </div>
          <span className="font-bold text-status-critical">
            -{formatMoneyBR(centsToReais(expenseTotal))}
          </span>
        </button>
        {openSections.expense && (
          <div className="pl-8 py-1 space-y-1">
            {data.expense.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">Nenhuma despesa no período.</p>
            ) : (
              data.expense.map((r) => (
                <div key={r.category} className="flex items-center justify-between text-sm py-1">
                  <span className="text-foreground">
                    {EXPENSE_LABELS[r.category] || r.category}
                    <span className="text-muted-foreground ml-2 text-xs">({r.count})</span>
                  </span>
                  <span className="text-foreground">
                    -{formatMoneyBR(centsToReais(r.total_cents))}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        <div className="border-t border-border mt-3 pt-3 flex items-center justify-between px-2">
          <span className="font-bold text-base">Resultado</span>
          <span
            className={`font-bold text-base ${
              data.net_cents >= 0 ? 'text-status-success' : 'text-status-critical'
            }`}
          >
            {data.net_cents < 0 ? '-' : ''}
            {formatMoneyBR(Math.abs(centsToReais(data.net_cents)))}
          </span>
        </div>
      </div>
    </Card>
  );
}
