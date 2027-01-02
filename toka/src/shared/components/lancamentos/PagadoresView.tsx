import { useMemo } from "react";
import { Users } from "lucide-react";

import { formatMoneyBR } from "../../utils/format";
import type { Lancamento } from "../../lib/lancamentos/types";
import { ResponsiveTable } from "../../ui/responsive-table";

type Flow = "receber" | "pagar";

// Money the agency expects to receive vs. money it owes out. Charges and manual
// entradas are receivables; commissions, transfers, royalties and manual saídas
// are payables.
function flowOf(l: Lancamento): Flow {
  if (l.kind === "charge") return "receber";
  if (l.kind === "transaction") return l.kind_data.direction === "entrada" ? "receber" : "pagar";
  return "pagar";
}

const SETTLED = new Set(["pago", "processado", "cancelado", "revertido"]);
const CLOSED = new Set(["cancelado", "revertido"]);

export interface PagadorGroup {
  key: string;
  id?: string;
  label: string;
  kind: string;
  receber: number;
  pagar: number;
  pendente: number;
  count: number;
}

export function aggregatePagadores(lancamentos: Lancamento[]): PagadorGroup[] {
  const map = new Map<string, PagadorGroup>();
  for (const l of lancamentos) {
    if (CLOSED.has(l.status)) continue;
    const idOrLabel = l.counterparty.id ?? l.counterparty.label;
    const key = `${l.counterparty.kind}:${idOrLabel}`;
    let g = map.get(key);
    if (!g) {
      g = { key, id: l.counterparty.id, label: l.counterparty.label, kind: l.counterparty.kind, receber: 0, pagar: 0, pendente: 0, count: 0 };
      map.set(key, g);
    }
    const amount = l.amount || 0;
    const openAmount =
      l.kind === "charge" ? Math.max(0, amount - (l.kind_data.paid_amount ?? 0)) : amount;
    if (flowOf(l) === "receber") g.receber += amount;
    else g.pagar += amount;
    if (!SETTLED.has(l.status)) g.pendente += openAmount;
    g.count += 1;
  }
  return Array.from(map.values()).sort((a, b) => b.receber + b.pagar - (a.receber + a.pagar));
}

const KIND_LABEL: Record<string, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  broker: "Corretor",
  partner: "Parceiro",
  external: "Externo",
  desconhecido: "Sem identificação",
};

interface PagadoresViewProps {
  lancamentos: Lancamento[];
  onSelect?: (group: PagadorGroup) => void;
}

export function PagadoresView({ lancamentos, onSelect }: PagadoresViewProps) {
  const groups = useMemo(() => aggregatePagadores(lancamentos), [lancamentos]);

  return (
    <ResponsiveTable
      data={groups}
      getRowKey={(g) => g.key}
      caption="Partes relacionadas"
      onRowClick={onSelect ? (g) => onSelect(g) : undefined}
      empty={
        <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
          <p className="text-sm font-bold text-foreground">Nenhuma parte relacionada encontrada</p>
          <p className="mt-1 text-xs text-muted-foreground">Pagadores e beneficiários aparecem conforme os lançamentos são criados.</p>
        </div>
      }
      columns={[
        {
          key: "parte",
          header: "Parte relacionada",
          primary: true,
          cell: (g) => (
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              <div className="min-w-0">
                <div className="truncate font-bold text-foreground">{g.label}</div>
                <div className="text-xs text-muted-foreground">{KIND_LABEL[g.kind] ?? g.kind}</div>
              </div>
            </div>
          ),
        },
        {
          key: "receber",
          header: "A receber",
          cell: (g) => <span className="text-status-ok">{g.receber > 0 ? formatMoneyBR(g.receber, { withSymbol: true }) : "—"}</span>,
        },
        {
          key: "pagar",
          header: "A pagar",
          cell: (g) => <span className="text-status-info">{g.pagar > 0 ? formatMoneyBR(g.pagar, { withSymbol: true }) : "—"}</span>,
        },
        {
          key: "pendente",
          header: "Em aberto",
          cell: (g) => <span className="text-status-warning">{g.pendente > 0 ? formatMoneyBR(g.pendente, { withSymbol: true }) : "—"}</span>,
        },
        {
          key: "count",
          header: "Itens",
          cell: (g) => <span className="text-muted-foreground">{g.count}</span>,
        },
      ]}
    />
  );
}
