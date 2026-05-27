import type { Lancamento } from "./types";

// Detecção de divergência operacional entre o que foi cobrado/esperado
// e o que efetivamente entrou. A regra é conservadora — só sinaliza
// quando o backend já cravou o ciclo (status `pago`) e o valor pago
// diverge do total cobrado por mais de 1 centavo. Tolerância pequena
// evita falso positivo de arredondamento entre gateway e nosso livro.
//
// Fase 4 cobre apenas `charge`. Outros kinds (commission, transfer,
// royalty) podem ganhar regras próprias depois — `divergence.ts`
// centraliza para que a UI (LancamentosTable, KPI, drawer) não
// duplique a heurística.

const DIVERGENCE_TOLERANCE_BRL = 0.01;

export interface DivergenceInfo {
  /** Diferença em reais — positivo: pagou a mais; negativo: pagou a menos. */
  delta: number;
  /** Valor esperado (do lado da nossa cobrança). */
  expected: number;
  /** Valor que efetivamente entrou. */
  received: number;
}

export function hasDivergence(lancamento: Lancamento): boolean {
  return computeDivergence(lancamento) !== null;
}

export function computeDivergence(
  lancamento: Lancamento,
): DivergenceInfo | null {
  if (lancamento.kind === "charge") {
    return computeChargeDivergence(lancamento);
  }
  // Outros kinds: regra ainda não definida. Manter explícito para que
  // uma futura extensão (ex: transfer com deduções inconsistentes,
  // royalty com base recalculada) seja deliberada.
  return null;
}

function computeChargeDivergence(
  lancamento: Extract<Lancamento, { kind: "charge" }>,
): DivergenceInfo | null {
  // Só comparamos quando o ciclo já fechou. Antes disso o valor pago
  // pode legitimamente ser zero (ou parcial em PARTIALLY_PAID), e a
  // divergência ainda é "estado em movimento".
  if (lancamento.status !== "pago") return null;

  const paid = lancamento.kind_data.paid_amount;
  if (paid === undefined || paid === null) return null;

  const expected = lancamento.amount;
  const delta = paid - expected;
  if (Math.abs(delta) <= DIVERGENCE_TOLERANCE_BRL) return null;

  return { delta, expected, received: paid };
}

/**
 * Texto curto para exibir em badge/tooltip. Sempre em PT-BR.
 */
export function describeDivergence(info: DivergenceInfo): string {
  const sign = info.delta > 0 ? "+" : "−";
  const formatter = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  return `Divergência ${sign}${formatter.format(Math.abs(info.delta))}`;
}
