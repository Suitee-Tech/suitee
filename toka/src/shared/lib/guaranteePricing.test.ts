import { describe, expect, it } from "vitest";
import {
  buildGuaranteeClauseText,
  checklistItemsForGuarantee,
  simulateGuaranteePricing,
} from "./guaranteePricing";

describe("guaranteePricing", () => {
  it("keeps EXTERNAL_CARD guarantee out of the monthly boleto total", () => {
    const sim = simulateGuaranteePricing({
      type: "GARANTIA_DIGITAL",
      baseRentCents: 300_000,
      condominiumCents: 60_000,
      iptuMonthlyCents: 20_000,
      fireInsuranceCents: 5_000,
      installmentCents: 35_000,
      billingChannel: "EXTERNAL_CARD",
      chargeMonthly: true,
      incomeMultiple: 3,
    });

    expect(sim.packageCents).toBe(380_000);
    expect(sim.boletoGuaranteeMonthlyCents).toBe(0);
    expect(sim.externalGuaranteeMonthlyCents).toBe(35_000);
    expect(sim.tenantTotalMonthlyCents).toBe(385_000); // package + fire insurance only
    expect(sim.minIncomeCents).toBe(1_140_000);
    expect(sim.moveInReimbursable).toBe(false);
  });

  it("includes BOLETO guarantee installment inside tenantTotalMonthlyCents", () => {
    const sim = simulateGuaranteePricing({
      type: "SEGURO_FIANCA",
      baseRentCents: 300_000,
      condominiumCents: 60_000,
      iptuMonthlyCents: 20_000,
      fireInsuranceCents: 5_000,
      installmentCents: 25_000,
      billingChannel: "BOLETO",
      chargeMonthly: true,
    });

    expect(sim.boletoGuaranteeMonthlyCents).toBe(25_000);
    expect(sim.externalGuaranteeMonthlyCents).toBe(0);
    expect(sim.tenantTotalMonthlyCents).toBe(410_000);
  });

  it("enforces the 3x pure-rent cap for cash deposits (not package)", () => {
    const ok = simulateGuaranteePricing({
      type: "CAUCAO",
      subtype: "DINHEIRO",
      baseRentCents: 300_000,
      condominiumCents: 80_000,
      iptuMonthlyCents: 20_000,
      fireInsuranceCents: 0,
      totalAmountCents: 900_000,
    });
    expect(ok.depositCapCents).toBe(900_000);
    expect(ok.exceedsDepositCap).toBe(false);

    const over = simulateGuaranteePricing({
      type: "CAUCAO",
      subtype: "DINHEIRO",
      baseRentCents: 300_000,
      condominiumCents: 80_000,
      iptuMonthlyCents: 20_000,
      fireInsuranceCents: 0,
      totalAmountCents: 1_000_000,
    });
    expect(over.exceedsDepositCap).toBe(true);
  });

  it("builds Art. 37 / Art. 42 clauses and marks FIADOR checklist docs for the guarantor", () => {
    expect(buildGuaranteeClauseText(null, 6000)).toContain("arts. 37");
    expect(
      buildGuaranteeClauseText({
        type: "SEM_GARANTIA",
        legal_category: "SEM_GARANTIA",
        workflow_status: "APROVADA",
        payout_mode: "OWN_PORTFOLIO",
      }),
    ).toContain("6º dia útil");

    const fiadorDocs = checklistItemsForGuarantee("FIADOR");
    expect(fiadorDocs.length).toBeGreaterThanOrEqual(4);
    expect(fiadorDocs.every((item) => item.forGuarantor)).toBe(true);
  });

  it("distinguishes reference/legal ranges from values explicitly defined in the form", () => {
    const capEst = simulateGuaranteePricing({
      type: "TITULO_CAPITALIZACAO",
      baseRentCents: 320_000,
      condominiumCents: 0,
      iptuMonthlyCents: 0,
      fireInsuranceCents: 0,
    });
    expect(capEst.estimateSource).toBe("REFERENCE_ESTIMATE");
    expect(capEst.moveInRangeMinCents).toBe(1_920_000);
    expect(capEst.moveInRangeMaxCents).toBe(3_840_000);

    const caucaoCap = simulateGuaranteePricing({
      type: "CAUCAO",
      subtype: "DINHEIRO",
      baseRentCents: 320_000,
      condominiumCents: 0,
      iptuMonthlyCents: 0,
      fireInsuranceCents: 0,
    });
    expect(caucaoCap.estimateSource).toBe("LEGAL_CAP");
    expect(caucaoCap.moveInRangeMinCents).toBe(0);
    expect(caucaoCap.moveInRangeMaxCents).toBe(960_000);

    const quoted = simulateGuaranteePricing({
      type: "SEGURO_FIANCA",
      baseRentCents: 320_000,
      condominiumCents: 0,
      iptuMonthlyCents: 0,
      fireInsuranceCents: 0,
      installmentCents: 28_000,
      billingChannel: "BOLETO",
    });
    expect(quoted.estimateSource).toBe("QUOTED");
    expect(quoted.moveInCents).toBe(28_000);

    const fromTotal = simulateGuaranteePricing({
      type: "SEGURO_FIANCA",
      baseRentCents: 320_000,
      condominiumCents: 0,
      iptuMonthlyCents: 0,
      fireInsuranceCents: 0,
      totalAmountCents: 360_000,
      installments: 12,
      billingChannel: "BOLETO",
    });
    expect(fromTotal.estimateSource).toBe("QUOTED");
    expect(fromTotal.moveInCents).toBe(30_000);
    expect(fromTotal.estimateLabel).toBe("Derivado do total");
  });

  it("includes extra clause fields and handles non-cash caução and clamping edge cases", () => {
    const propertyClause = buildGuaranteeClauseText({
      type: "CAUCAO",
      legal_category: "CAUCAO",
      subtype: "IMOVEL",
      workflow_status: "APROVADA",
      payout_mode: "OWN_PORTFOLIO",
      details: { registration_number: "12.345", notary_office: "2º Ofício de RI" },
    });
    expect(propertyClause).toContain("12.345");
    expect(propertyClause).toContain("2º Ofício de RI");

    const cashClause = buildGuaranteeClauseText({
      type: "CAUCAO",
      legal_category: "CAUCAO",
      subtype: "DINHEIRO",
      workflow_status: "APROVADA",
      payout_mode: "OWN_PORTFOLIO",
      total_amount_cents: 600_000,
      details: { savings_account_summary: "Banco X Ag 0001" },
    });
    expect(cashClause).toContain("Banco X Ag 0001");

    const insuranceClause = buildGuaranteeClauseText({
      type: "SEGURO_FIANCA",
      legal_category: "SEGURO_FIANCA",
      workflow_status: "GARANTIA_ATIVA",
      payout_mode: "GUARANTEED_PAYOUT",
      provider_name: "Porto Seguro",
      policy_or_ref: "AP-77",
      installments: 12,
      installment_cents: 25_000,
      valid_from: "2027-01-01",
      valid_until: "2027-12-31",
    });
    expect(insuranceClause).toContain("12× de");
    expect(insuranceClause).toContain("01/01/2027");
    expect(insuranceClause).toContain("31/12/2027");

    const nonCashCaucao = simulateGuaranteePricing({
      type: "CAUCAO",
      subtype: "IMOVEL",
      baseRentCents: 300_000,
      condominiumCents: 0,
      iptuMonthlyCents: 0,
      fireInsuranceCents: 0,
      totalAmountCents: 50_000_000,
    });
    expect(nonCashCaucao.moveInCents).toBe(0);
    expect(nonCashCaucao.estimateExplanation).toContain("500.000,00");

    const clamped = simulateGuaranteePricing({
      type: "SEGURO_FIANCA",
      baseRentCents: 300_000,
      condominiumCents: 0,
      iptuMonthlyCents: 0,
      fireInsuranceCents: 0,
      totalAmountCents: 600_000,
      installments: 120,
      incomeMultiple: Number.NaN,
    });
    expect(clamped.minIncomeCents).toBe(900_000);
    expect(clamped.moveInCents).toBe(10_000); // clamped to 60 installments
  });
});
