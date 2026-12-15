import type { Charge } from "../../services/charge.service";
import type { Invoice } from "../../finance/types";
import { formatCompetencia } from "../../utils/format";
import { normalizeChargeStatus } from "../../utils/charge";
import { chargeReceivableAmounts } from "./economicRecords";

/**
 * Plano financeiro de um contrato, na tela de detalhes.
 *
 * Os dois fluxos cobram por fontes diferentes e isso já causou um painel
 * vazio: locação é cobrada por `charges` vinculadas ao **contrato**
 * (competência + vencimento), enquanto venda usa `invoices` do **negócio**.
 * Ler a fonte errada devolve lista vazia mesmo com cobranças emitidas e pagas.
 */
export type ContractPlanSource = "rent" | "sale";

export interface ContractPlanRow {
  id: string;
  /** Competência na locação; "n/N" nas parcelas de venda. */
  label: string;
  dueDate?: string;
  amount: number;
  /** Status no vocabulário de cobrança (PENDING, PAID, PARTIALLY_PAID...). */
  status: string;
}

export interface ContractPlanTotals {
  /** Cobranças ativas (canceladas e reversas ficam fora). */
  count: number;
  emitted: number;
  received: number;
  open: number;
  overdue: number;
}

export interface ContractPlanInput {
  source: ContractPlanSource;
  charges?: readonly Charge[];
  invoices?: readonly Invoice[];
}

export function buildContractPlanRows({ source, charges = [], invoices = [] }: ContractPlanInput): ContractPlanRow[] {
  if (source === "rent") {
    return charges
      .map((charge) => ({
        id: charge.id,
        label: charge.reference_month
          ? formatCompetencia(charge.reference_month)
          : charge.description || "Cobrança",
        dueDate: charge.due_date,
        amount: charge.total_amount ?? charge.amount ?? 0,
        status: normalizeChargeStatus(charge.status),
      }))
      // O plano é lido em ordem cronológica de vencimento.
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  }

  if (source === "sale" && charges.length > 0) {
    return charges
      .map((charge) => ({
        id: charge.id,
        label: charge.description || (charge.reference_month ? formatCompetencia(charge.reference_month) : "Parcela"),
        dueDate: charge.due_date,
        amount: charge.total_amount ?? charge.amount ?? 0,
        status: normalizeChargeStatus(charge.status),
      }))
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  }

  return invoices.map((invoice, index) => ({
    id: invoice.id,
    label: `${index + 1}/${invoices.length}`,
    dueDate: invoice.due_date,
    amount: invoice.amount,
    status: normalizeChargeStatus(invoice.status),
  }));
}

/**
 * Totais do plano emitido. Reaproveita `chargeReceivableAmounts` para que o
 * valor recebido de uma baixa parcial não seja perdido e cancelamentos não
 * inflem os indicadores.
 */
export function summarizeContractPlan(charges: readonly Charge[] = []): ContractPlanTotals {
  const totals: ContractPlanTotals = { count: 0, emitted: 0, received: 0, open: 0, overdue: 0 };

  for (const charge of charges) {
    const rawStatus = String(charge.status ?? "").trim().toUpperCase();
    if (rawStatus === "CANCELLED" || rawStatus === "REVERSED") continue;

    const { paid, pending, overdue } = chargeReceivableAmounts(charge);
    totals.count += 1;
    totals.received += paid;
    totals.open += pending + overdue;
    totals.overdue += overdue;
  }

  totals.emitted = totals.received + totals.open;
  return totals;
}

export type RentalChargeFilter = "all" | "open" | "overdue" | "paid";
export type RentalChargeSectionKey = "overdue" | "open" | "paid" | "closed";

export interface RentalChargeCounts {
  all: number;
  open: number;
  overdue: number;
  paid: number;
}

export interface RentalChargeSection {
  key: RentalChargeSectionKey;
  label: string;
  charges: Charge[];
}

export interface OrganizedRentalCharges {
  counts: RentalChargeCounts;
  sections: RentalChargeSection[];
  items: Charge[];
}

const ISO_DAY_PREFIX = /^\d{4}-\d{2}-\d{2}$/;

function chargeDueSortKey(charge: Pick<Charge, "due_date" | "reference_month">): string {
  const day = charge.due_date?.trim().slice(0, 10) ?? "";
  if (ISO_DAY_PREFIX.test(day)) return day;

  const ref = charge.reference_month?.trim() ?? "";
  if (ref) return `${ref}-99`;

  return "9999-99-99";
}

function classifyChargeSection(status: string): RentalChargeSectionKey {
  const normalized = normalizeChargeStatus(status);
  if (normalized === "OVERDUE") return "overdue";
  if (normalized === "PAID") return "paid";
  if (normalized === "CANCELLED" || normalized === "REVERSED") return "closed";
  return "open";
}

/**
 * Ordena cobranças de locação em ordem cronológica determinística de
 * vencimento (e competência/descrição/id no desempate) para evitar listagens
 * em ordem arbitrária de atualização no banco.
 */
export function sortRentalChargesChronologically(charges: readonly Charge[] = []): Charge[] {
  return [...charges].sort((a, b) => {
    const dueCmp = chargeDueSortKey(a).localeCompare(chargeDueSortKey(b));
    if (dueCmp !== 0) return dueCmp;

    const refA = a.reference_month?.trim() || "9999-99";
    const refB = b.reference_month?.trim() || "9999-99";
    const refCmp = refA.localeCompare(refB);
    if (refCmp !== 0) return refCmp;

    const descCmp = (a.description || a.type || "").localeCompare(b.description || b.type || "");
    if (descCmp !== 0) return descCmp;

    return (a.id || "").localeCompare(b.id || "");
  });
}

const SECTION_META: ReadonlyArray<{ key: RentalChargeSectionKey; label: string }> = [
  { key: "overdue", label: "Em atraso" },
  { key: "open", label: "Em aberto" },
  { key: "paid", label: "Pagas" },
  { key: "closed", label: "Canceladas e reversadas" },
];

const FILTER_SECTIONS: Record<RentalChargeFilter, ReadonlyArray<RentalChargeSectionKey>> = {
  all: ["overdue", "open", "paid", "closed"],
  open: ["overdue", "open"],
  overdue: ["overdue"],
  paid: ["paid"],
};

/**
 * Agrupa e ordena cobranças da locação por prioridade operacional
 * (em atraso → em aberto → pagas → canceladas) mantendo ordem cronológica
 * crescente dentro de cada grupo.
 */
export function organizeRentalCharges(
  charges: readonly Charge[] = [],
  filter: RentalChargeFilter = "all",
): OrganizedRentalCharges {
  const buckets: Record<RentalChargeSectionKey, Charge[]> = {
    overdue: [],
    open: [],
    paid: [],
    closed: [],
  };

  for (const charge of charges) {
    buckets[classifyChargeSection(charge.status)].push(charge);
  }

  const counts: RentalChargeCounts = {
    all: charges.length,
    open: buckets.overdue.length + buckets.open.length,
    overdue: buckets.overdue.length,
    paid: buckets.paid.length,
  };

  const allowedKeys = new Set<RentalChargeSectionKey>(FILTER_SECTIONS[filter]);
  const sections: RentalChargeSection[] = [];

  for (const meta of SECTION_META) {
    if (!allowedKeys.has(meta.key)) continue;
    const raw = buckets[meta.key];
    if (raw.length === 0) continue;
    sections.push({
      key: meta.key,
      label: meta.label,
      charges: sortRentalChargesChronologically(raw),
    });
  }

  return {
    counts,
    sections,
    items: sections.flatMap((section) => section.charges),
  };
}
