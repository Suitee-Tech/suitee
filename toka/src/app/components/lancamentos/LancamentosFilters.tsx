import { AlertOctagon, Search, X } from "lucide-react";
import { useId } from "react";

import { Button } from "../ui/button";
import { statusLabel } from "../../lib/lancamentos/status";
import type { LancamentoStatus } from "../../lib/lancamentos/types";
import type { LancamentosFilters as FiltersState } from "../../queries/lancamentos";

export { LancamentosFilters } from "../../../shared/components/lancamentos/LancamentosFilters";

// Barra sticky de filtros transversais. Versão v1 cobre: busca livre,
// período (from/to) e seleção de status. Filtro de partner virá com
// Fase 4 (multi-tenant cross-context). Componente puro — recebe
// estado e onChange, sem acessar contextos.

interface LancamentosFiltersProps {
  value: FiltersState;
  onChange: (next: FiltersState) => void;
  /** Subconjunto de status visíveis no select — depende do tab ativo. */
  availableStatuses?: LancamentoStatus[];
}

const DEFAULT_STATUSES: LancamentoStatus[] = [
  "pendente",
  "aprovado",
  "pago",
  "processado",
  "vencido",
  "parcial",
  "cancelado",
];

function LancamentosFiltersApp({
  value,
  onChange,
  availableStatuses = DEFAULT_STATUSES,
}: LancamentosFiltersProps) {
  const searchId = useId();
  const fromId = useId();
  const toId = useId();
  const statusId = useId();

  const hasAny =
    Boolean(value.search) ||
    Boolean(value.from) ||
    Boolean(value.to) ||
    Boolean(value.divergentOnly) ||
    (value.statuses && value.statuses.length > 0);

  const update = (patch: Partial<FiltersState>) => {
    onChange({ ...value, ...patch });
  };

  const toggleStatus = (s: LancamentoStatus) => {
    const current = value.statuses ?? [];
    const next = current.includes(s)
      ? current.filter((x) => x !== s)
      : [...current, s];
    update({ statuses: next });
  };

  return (
    <div className="sticky top-0 z-10 bg-card border border-border rounded-xl p-3 flex flex-col gap-3 shadow-sm">
      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-3 items-end">
        <div>
          <label
            htmlFor={searchId}
            className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
          >
            Buscar
          </label>
          <div className="relative mt-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              id={searchId}
              type="search"
              value={value.search ?? ""}
              onChange={(e) => update({ search: e.target.value })}
              placeholder="ID, contraparte, origem…"
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
        </div>
        <div>
          <label
            htmlFor={fromId}
            className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
          >
            De
          </label>
          <input
            id={fromId}
            type="date"
            value={value.from ?? ""}
            onChange={(e) => update({ from: e.target.value || undefined })}
            className="mt-1 px-3 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
        <div>
          <label
            htmlFor={toId}
            className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
          >
            Até
          </label>
          <input
            id={toId}
            type="date"
            value={value.to ?? ""}
            onChange={(e) => update({ to: e.target.value || undefined })}
            className="mt-1 px-3 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap" aria-label="Filtros de status" id={statusId}>
        <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground mr-1">
          Status
        </span>
        {availableStatuses.map((s) => {
          const active = value.statuses?.includes(s) ?? false;
          return (
            <button
              key={s}
              type="button"
              onClick={() => toggleStatus(s)}
              aria-pressed={active}
              className={
                active
                  ? "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border bg-primary text-primary-foreground border-primary"
                  : "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border bg-background text-foreground border-border hover:border-primary"
              }
            >
              {statusLabel(s)}
            </button>
          );
        })}
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <button
          type="button"
          onClick={() => update({ divergentOnly: !value.divergentOnly })}
          aria-pressed={Boolean(value.divergentOnly)}
          className={
            value.divergentOnly
              ? "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border bg-status-warning text-status-warning-foreground border-status-warning"
              : "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border bg-background text-status-warning border-status-warning/40 hover:border-status-warning"
          }
          title="Mostrar apenas lançamentos em divergência (precisam de conciliação)"
        >
          <AlertOctagon className="w-3.5 h-3.5" /> Em divergência
        </button>
        {hasAny && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() =>
              onChange({
                search: "",
                from: undefined,
                to: undefined,
                statuses: [],
                divergentOnly: undefined,
                kinds: value.kinds,
              })
            }
          >
            <X className="w-3.5 h-3.5" /> Limpar
          </Button>
        )}
      </div>
    </div>
  );
}

void LancamentosFiltersApp;
