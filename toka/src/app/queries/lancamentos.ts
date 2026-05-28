import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import { chargeService, type Charge } from "../services/charge.service";
import {
  commissionService,
  type Commission,
} from "../services/commission.service";
import {
  transferService,
  type OwnerTransfer,
} from "../services/transfer.service";
import {
  payoutOrderService,
  type PayoutOrder,
} from "../services/payoutOrder.service";

import { mapLancamentos } from "../lib/lancamentos/mappers";
import type {
  CounterpartyKind,
  Lancamento,
  LancamentoKind,
  LancamentoStatus,
} from "../lib/lancamentos/types";

// Fonte única de leitura da Inbox de Lançamentos. Agrega os 4
// services em paralelo via useQueries — mantém charges/commissions/
// transfers/payouts vivos sem amarrar à CRMContext (que não expõe
// todos eles hoje). `staleTime` baixo (30s) reflete mudanças feitas
// em outras telas (NovaCobranca, MarkPaid, etc.) sem precisar de
// invalidação manual cruzada.

const STALE_TIME = 30 * 1000;

export const lancamentosKeys = {
  all: () => ["lancamentos"] as const,
  charges: () => ["lancamentos", "charges"] as const,
  commissions: () => ["lancamentos", "commissions"] as const,
  transfers: () => ["lancamentos", "transfers"] as const,
  payouts: () => ["lancamentos", "payouts", "royalty"] as const,
};

export interface LancamentosFilters {
  /** Texto livre — bate contra label da contraparte, descrição/id. */
  search?: string;
  /** Tipos a manter (default: todos). */
  kinds?: LancamentoKind[];
  /** Status normalizados a manter (default: todos). */
  statuses?: LancamentoStatus[];
  /** Intervalo de data — compara contra due_at quando presente, senão created_at. */
  from?: string;
  to?: string;
  /**
   * Filtro de contraparte — usado pelo deep link do
   * CounterpartyLancamentosLink (LeadDetails, Esteira, Partners).
   * Compara `id` exato e, quando `kind` está presente, também o tipo.
   */
  counterparty?: {
    kind?: CounterpartyKind;
    id: string;
  };
  /**
   * Quando `true`, mantém apenas lançamentos com
   * `timeline_summary.divergence_flag === true` — usado pelo toggle
   * "Em divergência" da Inbox para isolar itens que precisam de
   * conciliação (pago sem comprovante, valor divergente, etc.).
   */
  divergentOnly?: boolean;
}

export interface UseLancamentosListResult {
  data: Lancamento[];
  isLoading: boolean;
  isError: boolean;
  errors: Array<unknown>;
  // Útil para badges de erro parcial (1 dos 4 services pode falhar
  // sem invalidar a tela toda).
  partialFailures: LancamentoKind[];
  refetchAll: () => void;
}

/**
 * Agrega os 4 services em paralelo, mapeia via `mapLancamentos` e
 * aplica os filtros declarativos. Falhas parciais (ex: payouts
 * indisponível) não derrubam a Inbox — outras tabs ainda funcionam.
 */
export function useLancamentosList(
  filters: LancamentosFilters = {},
): UseLancamentosListResult {
  const queries = useQueries({
    queries: [
      {
        queryKey: lancamentosKeys.charges(),
        queryFn: async (): Promise<Charge[]> => {
          const res = await chargeService.getAll({ limit: 200 });
          return res?.data ?? [];
        },
        staleTime: STALE_TIME,
      },
      {
        queryKey: lancamentosKeys.commissions(),
        queryFn: async (): Promise<Commission[]> => {
          const res = await commissionService.list(200, 0);
          return res?.data ?? [];
        },
        staleTime: STALE_TIME,
      },
      {
        queryKey: lancamentosKeys.transfers(),
        queryFn: async (): Promise<OwnerTransfer[]> => {
          const res = await transferService.getAll({ limit: 200 });
          return res?.data ?? [];
        },
        staleTime: STALE_TIME,
      },
      {
        queryKey: lancamentosKeys.payouts(),
        queryFn: async (): Promise<PayoutOrder[]> => {
          const res = await payoutOrderService.list({
            source_type: "royalty_settlement",
            limit: 200,
          });
          return res?.items ?? [];
        },
        staleTime: STALE_TIME,
      },
    ],
  });

  const [chargesQ, commissionsQ, transfersQ, payoutsQ] = queries;

  const lancamentos = useMemo(() => {
    const all = mapLancamentos({
      charges: chargesQ.data,
      commissions: commissionsQ.data,
      transfers: transfersQ.data,
      payouts: payoutsQ.data,
    });
    return applyFilters(all, filters);
  }, [chargesQ.data, commissionsQ.data, transfersQ.data, payoutsQ.data, filters]);

  const partialFailures: LancamentoKind[] = [];
  if (chargesQ.isError) partialFailures.push("charge");
  if (commissionsQ.isError) partialFailures.push("commission");
  if (transfersQ.isError) partialFailures.push("transfer");
  if (payoutsQ.isError) partialFailures.push("royalty");

  return {
    data: lancamentos,
    isLoading: queries.some((q) => q.isLoading),
    isError: queries.every((q) => q.isError),
    errors: queries.map((q) => q.error).filter(Boolean),
    partialFailures,
    refetchAll: () => {
      queries.forEach((q) => q.refetch());
    },
  };
}

/**
 * Aplicação dos filtros em memória. Mantida exportada (e pura) para
 * testes unitários sem precisar montar QueryClient.
 */
export function applyFilters(
  lancamentos: Lancamento[],
  filters: LancamentosFilters,
): Lancamento[] {
  const { search, kinds, statuses, from, to, counterparty, divergentOnly } = filters;
  const needle = search?.trim().toLowerCase();
  const kindSet = kinds && kinds.length > 0 ? new Set(kinds) : null;
  const statusSet =
    statuses && statuses.length > 0 ? new Set(statuses) : null;
  const fromTime = from ? Date.parse(from) : null;
  const toTime = to ? Date.parse(to) : null;

  return lancamentos.filter((l) => {
    if (kindSet && !kindSet.has(l.kind)) return false;
    if (statusSet && !statusSet.has(l.status)) return false;
    if (divergentOnly && !l.timeline_summary.divergence_flag) return false;
    if (counterparty?.id) {
      if (l.counterparty.id !== counterparty.id) return false;
      if (counterparty.kind && l.counterparty.kind !== counterparty.kind) return false;
    }
    if (fromTime || toTime) {
      const refDate = l.due_at || l.created_at;
      const refTime = refDate ? Date.parse(refDate) : NaN;
      if (Number.isFinite(refTime)) {
        if (fromTime && refTime < fromTime) return false;
        if (toTime && refTime > toTime) return false;
      }
    }
    if (needle) {
      const hay = [
        l.id,
        l.counterparty.label,
        l.origin.label,
        l.origin.entity_id,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

/**
 * Agrupa um conjunto de lançamentos por kind. Útil para abas e KPIs.
 */
export function groupByKind(
  lancamentos: Lancamento[],
): Record<LancamentoKind, Lancamento[]> {
  const out: Record<LancamentoKind, Lancamento[]> = {
    charge: [],
    commission: [],
    transfer: [],
    royalty: [],
  };
  for (const l of lancamentos) out[l.kind].push(l);
  return out;
}
