import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANALYSIS_POLICY,
  computeHouseholdCompositions,
  getSpouseInheritanceInfo,
  resolvePartyCriterionRequirement,
  summarizeDealAnalysisBadge,
} from "./analysisPolicy";
import type { DealDTO, PartyDTO } from "../services/deal.service";

function makeParty(partial: Partial<PartyDTO> & Pick<PartyDTO, "id" | "role">): PartyDTO {
  return {
    name: partial.id,
    email: `${partial.id}@example.com`,
    is_primary: false,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    ...partial,
  };
}

describe("analysisPolicy", () => {
  it("aplica defaults de Venda e propaga herança de cônjuge e overrides", () => {
    const owner = makeParty({ id: "owner-1", role: "owner", is_primary: true, name: "Ana" });
    const ownerSpouse = makeParty({
      id: "owner-spouse",
      role: "spouse",
      spouse_of_party_id: "owner-1",
      name: "Carlos",
    });
    const buyer = makeParty({ id: "buyer-1", role: "buyer", is_primary: true });
    const buyerPj = makeParty({ id: "buyer-pj", role: "buyer", kind: "company", document: "12345678000199" });

    const deal: Pick<DealDTO, "type" | "parties" | "analysis_overrides"> = {
      type: "SALE",
      parties: [owner, ownerSpouse, buyer, buyerPj],
    };

    expect(resolvePartyCriterionRequirement(deal, owner, "cnd", DEFAULT_ANALYSIS_POLICY)).toBe("required");
    expect(resolvePartyCriterionRequirement(deal, ownerSpouse, "cnd", DEFAULT_ANALYSIS_POLICY)).toBe("required");
    expect(resolvePartyCriterionRequirement(deal, buyer, "cnd", DEFAULT_ANALYSIS_POLICY)).toBe("optional");
    expect(resolvePartyCriterionRequirement(deal, buyerPj, "score", DEFAULT_ANALYSIS_POLICY)).toBe("optional");

    const info = getSpouseInheritanceInfo(deal, ownerSpouse, DEFAULT_ANALYSIS_POLICY);
    expect(info?.label).toBe("Herdado de Ana");
    expect(info?.contextHint).toMatch(/Confusão patrimonial/i);

    // Override on principal propagates to spouse unless spouse overrides explicitly.
    const withOverride = {
      ...deal,
      analysis_overrides: { "owner-1": { score: "required" as const } },
    };
    expect(resolvePartyCriterionRequirement(withOverride, ownerSpouse, "score", DEFAULT_ANALYSIS_POLICY)).toBe("required");

    const withSpouseOverride = {
      ...deal,
      analysis_overrides: {
        "owner-1": { score: "required" as const },
        "owner-spouse": { score: "optional" as const },
      },
    };
    expect(resolvePartyCriterionRequirement(withSpouseOverride, ownerSpouse, "score", DEFAULT_ANALYSIS_POLICY)).toBe("optional");
  });

  it("calcula composição de renda e score do núcleo familiar na Locação", () => {
    const tenant = makeParty({
      id: "tenant-1",
      role: "tenant",
      is_primary: true,
      name: "Marina",
      due_diligence: {
        status: "PENDING",
        cnd_status: "",
        score_serasa: 780,
        monthly_income: 8000,
        updated_at: "2026-12-20T00:00:00Z",
      },
    });
    const spouse = makeParty({
      id: "spouse-1",
      role: "spouse",
      spouse_of_party_id: "tenant-1",
      name: "Lucas",
      due_diligence: {
        status: "PENDING",
        cnd_status: "",
        score_serasa: 620,
        monthly_income: 4000,
        updated_at: "2026-12-20T00:00:00Z",
      },
    });

    const groups = computeHouseholdCompositions({
      type: "RENT",
      value: 3000,
      parties: [tenant, spouse],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      principalId: "tenant-1",
      combinedIncome: 12000,
      averageScore: 700,
      rentCommitmentPct: 25,
    });
  });

  it("exclui opcionais do badge da aba e conta dispensados como atendidos", () => {
    const owner = makeParty({
      id: "owner-1",
      role: "owner",
      is_primary: true,
      due_diligence: {
        status: "PENDING",
        cnd_status: "",
        legal_opinion: "Aprovado",
        criteria: {
          cnd: { status: "waived" },
          legal_opinion: { status: "approved" },
        },
        updated_at: "2026-12-20T00:00:00Z",
      },
    });

    const summary = summarizeDealAnalysisBadge({
      type: "SALE",
      parties: [owner],
      due_diligence: { status: "PENDING", cnd_status: "", updated_at: "2026-12-20T00:00:00Z" },
    });
    expect(summary).toEqual({
      requiredTotal: 2,
      requiredSatisfied: 2,
      waivedCount: 1,
      hasRejected: false,
    });
  });
});
