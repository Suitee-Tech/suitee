import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { AlertTriangle, RefreshCw, Inbox as InboxIcon, X } from "lucide-react";
import { toast } from "sonner";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Button } from "../components/ui/button";

import { LancamentosKpis } from "../components/lancamentos/LancamentosKpis";
import { LancamentosFilters } from "../components/lancamentos/LancamentosFilters";
import { LancamentosTable } from "../components/lancamentos/LancamentosTable";
import { LancamentoSimpleDrawer } from "../components/lancamentos/LancamentoSimpleDrawer";
import { ChargeDetailDrawer } from "../components/ChargeDetailDrawer";
import { CommissionDetailDrawer } from "../components/CommissionDetailDrawer";

import {
  useLancamentosList,
  groupByKind,
  type LancamentosFilters as FiltersState,
} from "../queries/lancamentos";
import type {
  CounterpartyKind,
  Lancamento,
  LancamentoKind,
} from "../lib/lancamentos/types";
import type { Charge as ChargeDTO } from "../services/charge.service";
import type { Commission as CommissionDTO } from "../services/commission.service";
import { formatCurrencyBRL0 } from "../utils/format";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

type TabKey = "todos" | LancamentoKind;

const TAB_ORDER: TabKey[] = [
  "todos",
  "charge",
  "commission",
  "transfer",
  "royalty",
];

const TAB_LABEL: Record<TabKey, string> = {
  todos: "Todos",
  charge: "Cobranças",
  commission: "Comissões",
  transfer: "Repasses",
  royalty: "Royalties",
};

const VALID_COUNTERPARTY_KINDS: CounterpartyKind[] = [
  "tenant",
  "owner",
  "broker",
  "partner",
  "external",
  "desconhecido",
];

function initialFiltersFromUrl(
  params: URLSearchParams,
): FiltersState {
  const initial: FiltersState = {};
  const search = params.get("search");
  if (search) initial.search = search;
  const cpId = params.get("counterparty_id");
  const cpKindRaw = params.get("counterparty_kind") || undefined;
  const cpKind = cpKindRaw && (VALID_COUNTERPARTY_KINDS as string[]).includes(cpKindRaw)
    ? (cpKindRaw as CounterpartyKind)
    : undefined;
  if (cpId) initial.counterparty = { id: cpId, kind: cpKind };
  return initial;
}

export function LancamentosInbox() {
  const navigate = useNavigate();
  const { can } = usePermissionsContext();
  const canSeeRoyalties = can("partnerships:read");

  // Inicializa os filtros a partir da URL apenas no primeiro render —
  // o usuário pode mexer livremente depois sem que a URL "force"
  // o estado de volta. Deep link via CounterpartyLancamentosLink
  // (Fase 4) cai aqui.
  const [searchParams] = useSearchParams();
  const [filters, setFilters] = useState<FiltersState>(() =>
    initialFiltersFromUrl(searchParams),
  );
  const [tab, setTab] = useState<TabKey>("todos");
  const [selected, setSelected] = useState<Lancamento | null>(null);

  const queryFilters = useMemo<FiltersState>(() => {
    if (tab === "todos") return filters;
    return { ...filters, kinds: [tab] };
  }, [filters, tab]);

  const { data, isLoading, isError, partialFailures, refetchAll } =
    useLancamentosList(queryFilters);

  // Para os contadores das abas usamos a coleção SEM o filtro de kind
  // (mas com filtros de busca/status/período aplicados) — assim cada
  // aba mostra "quantos itens existem ali agora", coerente com o que
  // o usuário verá ao clicar.
  const { data: dataAcrossKinds } = useLancamentosList(filters);
  const grouped = useMemo(() => groupByKind(dataAcrossKinds), [dataAcrossKinds]);

  const visibleTabs = useMemo<TabKey[]>(
    () => TAB_ORDER.filter((t) => t !== "royalty" || canSeeRoyalties),
    [canSeeRoyalties],
  );

  const totalBruto = useMemo(
    () => dataAcrossKinds.reduce((s, l) => s + (l.amount || 0), 0),
    [dataAcrossKinds],
  );

  const openDrawer = (l: Lancamento) => setSelected(l);
  const closeDrawer = () => setSelected(null);
  const goToFinance = (note?: string) => {
    if (note) toast.info(note);
    navigate("/financeiro");
    closeDrawer();
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 space-y-6 max-w-[1440px] mx-auto w-full">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <InboxIcon className="w-6 h-6 text-primary-600" /> Lançamentos
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Visão única de cobranças, comissões, repasses e royalties.{" "}
            <span className="hidden sm:inline">
              Total bruto filtrado:{" "}
              <strong className="text-foreground tabular-nums">
                {formatCurrencyBRL0(totalBruto)}
              </strong>
            </span>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refetchAll}>
          <RefreshCw className="w-4 h-4" /> Atualizar
        </Button>
      </header>

      {isError && (
        <div className="rounded-xl border border-status-critical/30 bg-status-critical-soft text-status-critical px-4 py-3 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          Não foi possível carregar os lançamentos. Tente novamente em instantes.
        </div>
      )}
      {!isError && partialFailures.length > 0 && (
        <div className="rounded-xl border border-status-warning/30 bg-status-warning-soft text-status-warning px-4 py-3 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          Falha parcial — não foi possível carregar: {partialFailures.join(", ")}.
        </div>
      )}

      {filters.counterparty?.id && (
        <div className="rounded-xl border border-primary/40 bg-primary-50 text-primary-800 px-4 py-2.5 text-sm flex items-center justify-between gap-2">
          <span>
            Filtrando por contraparte{" "}
            <strong>
              {filters.counterparty.kind ?? "—"} · {filters.counterparty.id}
            </strong>
            . Os lançamentos abaixo correspondem apenas a este ID.
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setFilters((curr) => ({ ...curr, counterparty: undefined }))
            }
          >
            <X className="w-3.5 h-3.5" /> Limpar
          </Button>
        </div>
      )}

      <LancamentosKpis lancamentos={dataAcrossKinds} />

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <TabsList>
          {visibleTabs.map((t) => {
            const count =
              t === "todos"
                ? dataAcrossKinds.length
                : grouped[t as LancamentoKind].length;
            return (
              <TabsTrigger key={t} value={t}>
                {TAB_LABEL[t]}
                <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-muted text-muted-foreground">
                  {count}
                </span>
              </TabsTrigger>
            );
          })}
        </TabsList>

        {visibleTabs.map((t) => (
          <TabsContent key={t} value={t} className="mt-4 space-y-4">
            <LancamentosFilters value={filters} onChange={setFilters} />
            <LancamentosTable
              lancamentos={data}
              isLoading={isLoading}
              onSelect={openDrawer}
              extensionColumn={extensionColumnFor(t)}
            />
          </TabsContent>
        ))}
      </Tabs>

      {selected?.kind === "charge" && (
        <ChargeDetailDrawer
          charge={selected.source as ChargeDTO}
          onClose={closeDrawer}
          onAction={() =>
            goToFinance(
              "Ações de cobrança ficam em /financeiro. Levando você para lá.",
            )
          }
        />
      )}
      {selected?.kind === "commission" && (
        <CommissionDetailDrawer
          commission={selected.source as CommissionDTO}
          onClose={closeDrawer}
          onAction={() =>
            goToFinance(
              "Ações de comissão ficam em /financeiro. Levando você para lá.",
            )
          }
        />
      )}
      {(selected?.kind === "transfer" || selected?.kind === "royalty") && (
        <LancamentoSimpleDrawer
          lancamento={selected}
          onClose={closeDrawer}
          onNavigate={() =>
            goToFinance(
              selected.kind === "transfer"
                ? "Repasse será gerenciado em /financeiro."
                : "Royalty será gerenciado em /financeiro.",
            )
          }
        />
      )}
    </div>
  );
}

function extensionColumnFor(tab: TabKey) {
  if (tab === "commission") {
    return {
      header: "Líquido",
      render: (l: Lancamento) =>
        l.kind === "commission"
          ? formatCurrencyBRL0(l.net_amount ?? l.amount - l.kind_data.deductions_total)
          : "—",
    };
  }
  if (tab === "transfer") {
    return {
      header: "Líquido",
      render: (l: Lancamento) =>
        l.kind === "transfer"
          ? formatCurrencyBRL0(l.net_amount ?? l.amount)
          : "—",
    };
  }
  if (tab === "charge") {
    return {
      header: "Pago",
      render: (l: Lancamento) =>
        l.kind === "charge" && l.kind_data.paid_amount != null
          ? formatCurrencyBRL0(l.kind_data.paid_amount)
          : "—",
    };
  }
  return undefined;
}
