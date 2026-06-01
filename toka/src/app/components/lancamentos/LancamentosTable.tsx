import {
  FileText,
  Briefcase,
  Home,
  Crown,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import { clsx } from "clsx";

import { formatCurrencyBRL0 } from "../../utils/format";
import {
  statusBadgeVariant,
  statusLabel,
} from "../../lib/lancamentos/status";
import {
  computeDivergence,
  describeDivergence,
} from "../../lib/lancamentos/divergence";
import type {
  Lancamento,
  LancamentoKind,
} from "../../lib/lancamentos/types";

export { LancamentosTable } from "../../../shared/components/lancamentos/LancamentosTable";

// Tabela única que renderiza qualquer Lancamento. Colunas comuns
// resolvem 80% do caso; o slot opcional `extensionColumn` adiciona
// uma coluna contextual (ex: Deduções na tab Comissões). A tabela
// não conhece o drawer — apenas dispara `onSelect(l)`; a Inbox
// decide qual drawer abrir conforme `l.kind`.

interface LancamentosTableProps {
  lancamentos: Lancamento[];
  onSelect: (l: Lancamento) => void;
  isLoading?: boolean;
  /** Header customizado para uma coluna extra ao final (antes das ações). */
  extensionColumn?: {
    header: string;
    render: (l: Lancamento) => React.ReactNode;
  };
}

const KIND_META: Record<
  LancamentoKind,
  { label: string; icon: typeof FileText; bg: string; text: string }
> = {
  charge: {
    label: "Cobrança",
    icon: FileText,
    bg: "bg-status-info-soft",
    text: "text-status-info",
  },
  commission: {
    label: "Comissão",
    icon: Briefcase,
    bg: "bg-primary-50",
    text: "text-primary-700",
  },
  transfer: {
    label: "Repasse",
    icon: Home,
    bg: "bg-status-warning-soft",
    text: "text-status-warning",
  },
  royalty: {
    label: "Royalty",
    icon: Crown,
    bg: "bg-accent",
    text: "text-accent-foreground",
  },
};

const formatDate = (iso?: string) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    });
  } catch {
    return iso.split("T")[0];
  }
};

function LancamentosTableApp({
  lancamentos,
  onSelect,
  isLoading,
  extensionColumn,
}: LancamentosTableProps) {
  if (isLoading && lancamentos.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Carregando lançamentos…
      </div>
    );
  }

  if (lancamentos.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
        <p className="text-sm font-bold text-foreground">Nenhum lançamento encontrado</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Ajuste os filtros ou aguarde a próxima sincronização.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Desktop table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr className="text-left">
              <Th>Tipo</Th>
              <Th>Contraparte</Th>
              <Th>Origem</Th>
              <Th className="text-right">Valor</Th>
              <Th>Vencimento</Th>
              <Th>Status</Th>
              {extensionColumn && <Th>{extensionColumn.header}</Th>}
              <Th className="w-8" srOnly>
                Ações
              </Th>
            </tr>
          </thead>
          <tbody>
            {lancamentos.map((l) => (
              <Row
                key={`${l.kind}-${l.id}`}
                l={l}
                onSelect={onSelect}
                extension={extensionColumn?.render(l)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile card list */}
      <ul className="md:hidden divide-y divide-border">
        {lancamentos.map((l) => {
          const kind = KIND_META[l.kind];
          const variant = statusBadgeVariant(l.status);
          return (
            <li key={`${l.kind}-${l.id}`}>
              <button
                type="button"
                onClick={() => onSelect(l)}
                className="w-full text-left p-4 hover:bg-muted/30 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <KindBadge kind={l.kind} />
                    <p className="mt-1 text-sm font-bold text-foreground truncate">
                      {l.counterparty.label}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {l.origin.label ?? kind.label}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold tabular-nums text-foreground">
                      {formatCurrencyBRL0(l.amount)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(l.due_at)}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                  <span
                    className={clsx(
                      "inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border",
                      variant.bg,
                      variant.text,
                      variant.border,
                    )}
                  >
                    {statusLabel(l.status)}
                  </span>
                  <DivergenceBadge lancamento={l} />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

void LancamentosTableApp;

function Th({
  children,
  className,
  srOnly,
}: {
  children: React.ReactNode;
  className?: string;
  srOnly?: boolean;
}) {
  return (
    <th
      className={clsx(
        "px-4 py-2 text-xs font-bold uppercase tracking-wide",
        className,
      )}
    >
      {srOnly ? <span className="sr-only">{children}</span> : children}
    </th>
  );
}

function Row({
  l,
  onSelect,
  extension,
}: {
  l: Lancamento;
  onSelect: (l: Lancamento) => void;
  extension?: React.ReactNode;
}) {
  const variant = statusBadgeVariant(l.status);
  return (
    <tr
      onClick={() => onSelect(l)}
      className="border-t border-border cursor-pointer hover:bg-muted/30 transition-colors"
    >
      <td className="px-4 py-3">
        <KindBadge kind={l.kind} />
      </td>
      <td className="px-4 py-3 max-w-[220px]">
        <div className="font-bold text-foreground truncate" title={l.counterparty.label}>
          {l.counterparty.label}
        </div>
      </td>
      <td className="px-4 py-3 max-w-[220px]">
        <div className="text-muted-foreground truncate" title={l.origin.label ?? ""}>
          {l.origin.label ?? "—"}
        </div>
      </td>
      <td className="px-4 py-3 text-right font-bold tabular-nums text-foreground">
        {formatCurrencyBRL0(l.amount)}
      </td>
      <td className="px-4 py-3 text-muted-foreground tabular-nums">
        {formatDate(l.due_at)}
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={clsx(
              "inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border",
              variant.bg,
              variant.text,
              variant.border,
            )}
          >
            {statusLabel(l.status)}
          </span>
          <DivergenceBadge lancamento={l} />
        </div>
      </td>
      {extension !== undefined && (
        <td className="px-4 py-3 text-sm">{extension}</td>
      )}
      <td className="px-4 py-3 text-right">
        <ChevronRight className="w-4 h-4 text-muted-foreground inline" aria-hidden="true" />
      </td>
    </tr>
  );
}

function KindBadge({ kind }: { kind: LancamentoKind }) {
  const meta = KIND_META[kind];
  const Icon = meta.icon;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold",
        meta.bg,
        meta.text,
      )}
    >
      <Icon className="w-3 h-3" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

function DivergenceBadge({ lancamento }: { lancamento: Lancamento }) {
  // Render somente quando há divergência real. O click é absorvido
  // (stopPropagation) para que clicar no badge não dispare o
  // onSelect da row — o usuário vê a explicação no title sem
  // perder o foco da tabela.
  const info = computeDivergence(lancamento);
  if (!info) return null;
  const description = describeDivergence(info);
  return (
    <span
      title={description}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-status-critical-soft text-status-critical border border-status-critical/30"
    >
      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
      Divergente
    </span>
  );
}
