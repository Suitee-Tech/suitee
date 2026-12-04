import { describe, expect, it } from "vitest";
import { countFilledCriteriaForParty, criteriaForParty, isCompanyPartyLike } from "./types";

describe("documents/types due diligence PJ vs PF helpers", () => {
  it("detecta pessoa jurídica por kind ou CNPJ de 14 dígitos e restringe critérios", () => {
    expect(isCompanyPartyLike({ kind: "company" })).toBe(true);
    expect(isCompanyPartyLike({ document: "12.345.678/0001-90" })).toBe(true);
    expect(isCompanyPartyLike({ kind: "person", document: "123.456.789-00" })).toBe(false);

    expect(criteriaForParty({ kind: "company" })).toEqual(["cnd", "legal_opinion"]);
    expect(criteriaForParty({ kind: "person" })).toEqual(["score", "cnd", "legal_opinion", "income"]);
  });

  it("conta apenas os critérios aplicáveis ao papel PJ (ignora score e renda legados)", () => {
    expect(
      countFilledCriteriaForParty({
        kind: "company",
        due_diligence: {
          score_serasa: 800,
          monthly_income: 50000,
          cnd_status: "OK",
          legal_opinion: "",
        },
      }),
    ).toBe(1);

    expect(
      countFilledCriteriaForParty({
        kind: "person",
        due_diligence: {
          score_serasa: 800,
          monthly_income: 50000,
          cnd_status: "OK",
          legal_opinion: "Aprovado",
        },
      }),
    ).toBe(4);
  });
});
