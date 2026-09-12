import { describe, expect, it } from "vitest";

import { buildContractVariableData } from "./contractVariableData";

/**
 * Dia de vencimento vem das configurações da imobiliária. Quando a configuração
 * não existe, o chamador precisa poder dizer "não há dia" — e o builder não pode
 * transformar isso numa data plausível e errada.
 */
const rentalArgs = {
  dealDetails: { type: "RENT", parties: [], value: 3430 } as never,
  property: null,
  signers: [],
  buyerLead: null,
  sellerLead: null,
  brokersById: {},
  ownerLeadsById: {},
  rentalStartDate: "2026-09-14",
  rentalEndDate: "2029-03-14",
  computedEndDate: "2029-03-14",
  firstChargeDate: "2026-09-14",
  firstChargeType: "same_month_pro_rata" as const,
};

const build = (defaultDueDay: number) =>
  buildContractVariableData({
    ...rentalArgs,
    contract: { type: "locacao" } as never,
    defaultDueDay,
  });

describe("buildContractVariableData · vencimento padrão", () => {
  it("usa o dia configurado para a variável e para a data de vencimento", () => {
    const data = build(10);
    expect(data.rent_default_due_day).toBe("10");
    expect(data.rent_standard_due_date).toBe("10/10/2026");
  });

  it("respeita um dia diferente do padrão do sistema", () => {
    const data = build(25);
    expect(data.rent_default_due_day).toBe("25");
    expect(data.rent_standard_due_date).toBe("25/09/2026");
  });

  // `setUTCDate(0)` transborda para o último dia do mês anterior e valores
  // negativos andam para trás: davam uma data de vencimento plausível e errada
  // (0 → 01/10, -1 → 30/09) em vez de ficar em branco.
  it("não inventa data quando não há dia configurado", () => {
    for (const invalido of [0, -1, Number.NaN]) {
      const data = build(invalido);
      expect(data.rent_standard_due_date).toBe("");
    }
  });
});
