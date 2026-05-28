import type {
  CommissionLancamento,
  Lancamento,
  RoyaltyLancamento,
  TransferLancamento,
} from "./types";

// Detecção de divergência operacional. Regras conservadoras — só
// sinalizam quando o ciclo já cravou (status terminal) e algum
// invariante esperado foi violado. A UI (LancamentosTable, KPIs)
// consome via `hasDivergence` para badge/contagem; o drawer pode
// usar `computeDivergence` para mostrar o detalhe da reason.
//
// Tolerância pequena (1 centavo) em comparações numéricas evita
// falso positivo de arredondamento entre gateway e nosso livro,
// ou entre soma de deduções e net calculado.

const DIVERGENCE_TOLERANCE_BRL = 0.01;

export type DivergenceReason =
  | "amount_mismatch"
  | "missing_proof"
  | "missing_timestamp";

export interface DivergenceInfo {
  reason: DivergenceReason;
  /** Para `amount_mismatch`: diferença em reais (positivo: a mais; negativo: a menos). */
  delta?: number;
  /** Para `amount_mismatch`: valor esperado pelo nosso livro. */
  expected?: number;
  /** Para `amount_mismatch`: valor efetivamente registrado. */
  received?: number;
}

export function hasDivergence(lancamento: Lancamento): boolean {
  return computeDivergence(lancamento) !== null;
}

export function computeDivergence(
  lancamento: Lancamento,
): DivergenceInfo | null {
  switch (lancamento.kind) {
    case "charge":
      return computeChargeDivergence(lancamento);
    case "commission":
      return computeCommissionDivergence(lancamento);
    case "transfer":
      return computeTransferDivergence(lancamento);
    case "royalty":
      return computeRoyaltyDivergence(lancamento);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Charge — paid_amount diverge do total cobrado
// ─────────────────────────────────────────────────────────────────────
function computeChargeDivergence(
  lancamento: Extract<Lancamento, { kind: "charge" }>,
): DivergenceInfo | null {
  if (lancamento.status !== "pago") return null;
  const paid = lancamento.kind_data.paid_amount;
  if (paid === undefined || paid === null) return null;
  const expected = lancamento.amount;
  const delta = paid - expected;
  if (Math.abs(delta) <= DIVERGENCE_TOLERANCE_BRL) return null;
  return { reason: "amount_mismatch", delta, expected, received: paid };
}

// ─────────────────────────────────────────────────────────────────────
// Commission
//
// Regras (ambas dispararam — primeira que casar):
//   1. net_amount diverge de gross_amount - deductions_total — sinaliza
//      possível erro de edição inline de deduções. Só checada quando
//      gross_amount + net_amount estão presentes.
//   2. status `pago` sem proof_url — risco de compliance (pagamento
//      sem evidência anexada).
// ─────────────────────────────────────────────────────────────────────
function computeCommissionDivergence(
  lancamento: CommissionLancamento,
): DivergenceInfo | null {
  const { gross_amount, deductions_total, proof_url } = lancamento.kind_data;
  if (
    gross_amount !== undefined &&
    lancamento.net_amount !== undefined &&
    deductions_total !== undefined
  ) {
    const expected = gross_amount - deductions_total;
    const delta = lancamento.net_amount - expected;
    if (Math.abs(delta) > DIVERGENCE_TOLERANCE_BRL) {
      return {
        reason: "amount_mismatch",
        delta,
        expected,
        received: lancamento.net_amount,
      };
    }
  }

  if (lancamento.status === "pago" && !proof_url) {
    return { reason: "missing_proof" };
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────
// Transfer
//
// Regras (ambas dispararam — primeira que casar):
//   1. net_amount diverge de gross_rent - admin_fee_amount -
//      maintenance_deductions - other_deductions.
//   2. status `processado` sem processed_at — estado inconsistente
//      (a tela diz processado mas o timestamp não foi preenchido).
// ─────────────────────────────────────────────────────────────────────
function computeTransferDivergence(
  lancamento: TransferLancamento,
): DivergenceInfo | null {
  const {
    gross_rent,
    admin_fee_amount,
    maintenance_deductions,
    other_deductions,
    processed_at,
  } = lancamento.kind_data;
  if (lancamento.net_amount !== undefined) {
    const expected =
      gross_rent -
      admin_fee_amount -
      maintenance_deductions -
      other_deductions;
    const delta = lancamento.net_amount - expected;
    if (Math.abs(delta) > DIVERGENCE_TOLERANCE_BRL) {
      return {
        reason: "amount_mismatch",
        delta,
        expected,
        received: lancamento.net_amount,
      };
    }
  }

  if (lancamento.status === "processado" && !processed_at) {
    return { reason: "missing_timestamp" };
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────
// Royalty — status `pago` sem proof_url (compliance)
// ─────────────────────────────────────────────────────────────────────
function computeRoyaltyDivergence(
  lancamento: RoyaltyLancamento,
): DivergenceInfo | null {
  if (lancamento.status === "pago" && !lancamento.kind_data.proof_url) {
    return { reason: "missing_proof" };
  }
  return null;
}

/**
 * Texto curto para badge/tooltip. Sempre em PT-BR. Discrimina por
 * `reason` para gerar a frase apropriada — UI fica simples (só
 * mostra o que o util devolveu).
 */
export function describeDivergence(info: DivergenceInfo): string {
  switch (info.reason) {
    case "amount_mismatch": {
      const delta = info.delta ?? 0;
      const sign = delta > 0 ? "+" : "−";
      const formatter = new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
      });
      return `Divergência ${sign}${formatter.format(Math.abs(delta))}`;
    }
    case "missing_proof":
      return "Pago sem comprovante anexado";
    case "missing_timestamp":
      return "Status terminal sem timestamp";
  }
}
