import { useMemo } from "react";
import { AlertOctagon, ArrowDownCircle, ArrowUpCircle, Clock } from "lucide-react";

import { formatMoneyBR } from "../../utils/format";
import { computeDivergence } from "../../lib/lancamentos/divergence";
import type { Lancamento } from "../../lib/lancamentos/types";
import { FinanceKpiCard, type FinanceKpiTone } from "../finance/FinanceKpiCard";

interface LancamentosKpisProps {
  lancamentos: Lancamento[];
  onSelect?: (view: LancamentosKpiView) => void;
}

export type LancamentosKpiView = "receber" | "pagar" | "vencidos" | "divergencias";

interface KpiBucket {
  count: number;
  amount: number;
}

interface DivergenceBucket extends KpiBucket {
  differenceAmount: number;
}

function emptyBucket(): KpiBucket {
  return { count: 0, amount: 0 };
}

function emptyDivergenceBucket(): DivergenceBucket {
  return { count: 0, amount: 0, differenceAmount: 0 };
}

function openBalance(l: Lancamento): number {
  if (l.kind === "charge") {
    return Math.max(0, (l.amount || 0) - (l.kind_data.paid_amount ?? 0));
  }
  return Math.abs(l.net_amount ?? l.amount ?? 0);
}

export function classifyLancamentos(lancamentos: Lancamento[]) {
  const aReceber = emptyBucket();
  const aPagar = emptyBucket();
  const vencidos = emptyBucket();
  const divergencias = emptyDivergenceBucket();

  for (const l of lancamentos) {
    const openish =
      l.status === "pendente" ||
      l.status === "aprovado" ||
      l.status === "parcial" ||
      l.status === "vencido";
    const value = openBalance(l);

    if (openish) {
      if (l.kind === "charge") {
        aReceber.count += 1;
        aReceber.amount += value;
      } else if (l.kind === "commission" || l.kind === "transfer" || l.kind === "royalty") {
        aPagar.count += 1;
        aPagar.amount += value;
      } else if (l.kind === "transaction" && l.kind_data.direction === "entrada") {
        aReceber.count += 1;
        aReceber.amount += value;
      } else if (l.kind === "transaction" && l.kind_data.direction === "saida") {
        aPagar.count += 1;
        aPagar.amount += value;
      }
    }

    if (l.status === "vencido") {
      vencidos.count += 1;
      vencidos.amount += value;
    }

    const divergence = computeDivergence(l);
    if (divergence) {
      divergencias.count += 1;
      divergencias.amount += l.amount || 0;
      if (divergence.reason === "amount_mismatch") {
        divergencias.differenceAmount += Math.abs(divergence.delta ?? 0);
      }
    }
  }

  return { aReceber, aPagar, vencidos, divergencias };
}

export function LancamentosKpis({ lancamentos, onSelect }: LancamentosKpisProps) {
  const { aReceber, aPagar, vencidos, divergencias } = useMemo(
    () => classifyLancamentos(lancamentos),
    [lancamentos],
  );

  const countText = (count: number) => `${count} ${count === 1 ? "lançamento" : "lançamentos"}`;

  const renderCard = (
    icon: typeof ArrowDownCircle,
    label: string,
    amount: number,
    tone: FinanceKpiTone,
    subtitle: string,
    view: LancamentosKpiView,
    hint?: string,
  ) => (
    <FinanceKpiCard
      icon={icon}
      label={label}
      value={formatMoneyBR(amount)}
      tone={tone}
      subtitle={subtitle}
      title={hint}
      ariaLabel={onSelect ? `Filtrar por ${label}` : label}
      onClick={onSelect ? () => onSelect(view) : undefined}
    />
  );

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
      {renderCard(ArrowDownCircle, "A receber em aberto", aReceber.amount, "ok", countText(aReceber.count), "receber")}
      {renderCard(ArrowUpCircle, "A pagar em aberto", aPagar.amount, "info", countText(aPagar.count), "pagar")}
      {renderCard(Clock, "Vencidos", vencidos.amount, "critical", countText(vencidos.count), "vencidos")}
      {renderCard(
        AlertOctagon,
        "Diferenças calculadas",
        divergencias.differenceAmount,
        "warning",
        `${countText(divergencias.count)} (${formatMoneyBR(divergencias.amount)} sinalizados)`,
        "divergencias",
        "Soma somente das diferenças de valor que puderam ser calculadas. Outras sinalizações aparecem na contagem.",
      )}
    </div>
  );
}
