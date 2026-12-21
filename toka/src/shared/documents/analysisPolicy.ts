import type { AnalysisCriterion } from "./types";
import { ANALYSIS_CRITERIA, isCompanyPartyLike } from "./types";
import type { DealDTO, DealType, PartyDTO, PartyRole } from "../services/deal.service";

export type AnalysisRequirement = "required" | "optional";

export type AnalysisCriterionRules = Partial<Record<AnalysisCriterion, AnalysisRequirement>>;
export type AnalysisRoleRules = Partial<Record<PartyRole, AnalysisCriterionRules>>;
export type AnalysisPolicyRules = Partial<Record<DealType, AnalysisRoleRules>>;
export type AnalysisOverrides = Record<string, Partial<Record<AnalysisCriterion, AnalysisRequirement>>>;

export interface AnalysisPolicyDTO {
  schema_version: number;
  revision: number;
  spouse_inherits_principal: boolean;
  spouse_inherits_by_deal_type?: Partial<Record<DealType, boolean>>;
  rules: AnalysisPolicyRules;
  updated_at?: string;
  updated_by?: string;
  source: string;
}

export function spouseInheritsForDealType(
  policy: AnalysisPolicyDTO,
  dealType: DealType,
): boolean {
  const scoped = policy.spouse_inherits_by_deal_type?.[dealType];
  if (typeof scoped === "boolean") return scoped;
  return policy.spouse_inherits_principal;
}

export const ANALYSIS_POLICY_CORE_ROLES: Record<DealType, readonly PartyRole[]> = {
  SALE: ["buyer", "owner", "guarantor"],
  RENT: ["tenant", "guarantor", "owner"],
};

export const DEFAULT_ANALYSIS_POLICY: AnalysisPolicyDTO = {
  schema_version: 1,
  revision: 0,
  spouse_inherits_principal: true,
  spouse_inherits_by_deal_type: {
    SALE: true,
    RENT: true,
  },
  rules: {
    SALE: {
      buyer: { score: "optional", cnd: "optional", legal_opinion: "required", income: "optional" },
      owner: { score: "optional", cnd: "required", legal_opinion: "required", income: "optional" },
      guarantor: { score: "optional", cnd: "optional", legal_opinion: "required", income: "optional" },
    },
    RENT: {
      tenant: { score: "required", cnd: "optional", legal_opinion: "required", income: "required" },
      guarantor: { score: "required", cnd: "optional", legal_opinion: "required", income: "required" },
      owner: { score: "optional", cnd: "optional", legal_opinion: "required", income: "optional" },
    },
  },
  source: "platform_default",
};

function normalizeRequirement(raw?: string | null): AnalysisRequirement | null {
  if (raw === "required" || raw === "optional") return raw;
  return null;
}

function lookupRule(
  rules: AnalysisPolicyRules | undefined,
  dealType: DealType,
  role: PartyRole,
  criterion: AnalysisCriterion,
): AnalysisRequirement | null {
  const val = rules?.[dealType]?.[role]?.[criterion];
  return normalizeRequirement(val);
}

/**
 * Mirrors backend `deal.ResolvePartyCriterionRequirement` deterministically:
 *  1. per-deal/per-party explicit override
 *  2. company (PJ) cap: score and income default to optional
 *  3. spouse inheritance from `spouse_of_party_id` (including principal overrides)
 *  4. tenant policy matrix for (dealType, role, criterion)
 *  5. platform defaults (auxiliary roles default to optional)
 */
export function resolvePartyCriterionRequirement(
  deal: Pick<DealDTO, "type" | "parties" | "analysis_overrides">,
  party: PartyDTO,
  criterion: AnalysisCriterion,
  policy: AnalysisPolicyDTO = DEFAULT_ANALYSIS_POLICY,
  visited = new Set<string>(),
): AnalysisRequirement {
  if (party.role === "witness") return "optional";
  if (visited.has(party.id)) return "optional";
  visited.add(party.id);

  // 1. Explicit per-deal/per-party override wins.
  const explicit = normalizeRequirement(deal.analysis_overrides?.[party.id]?.[criterion]);
  if (explicit) return explicit;

  // 2. Company (PJ) parties keep score & income optional unless explicitly overridden above.
  if (isCompanyPartyLike(party) && (criterion === "score" || criterion === "income")) {
    return "optional";
  }

  const dealType: DealType = deal.type === "RENT" ? "RENT" : "SALE";

  // 3. Spouse inherits linked principal's effective requirement.
  if (party.role === "spouse" && spouseInheritsForDealType(policy, dealType)) {
    if (party.spouse_of_party_id) {
      const principal = (deal.parties ?? []).find((p) => p.id === party.spouse_of_party_id);
      if (principal) {
        return resolvePartyCriterionRequirement(deal, principal, criterion, policy, visited);
      }
    }
    const orphanRule = lookupRule(policy.rules, dealType, "spouse", criterion);
    if (orphanRule) return orphanRule;
    const fallbackRole: PartyRole = dealType === "RENT" ? "tenant" : "buyer";
    return (
      lookupRule(policy.rules, dealType, fallbackRole, criterion) ??
      lookupRule(DEFAULT_ANALYSIS_POLICY.rules, dealType, fallbackRole, criterion) ??
      "optional"
    );
  }

  // 4. Tenant policy matrix.
  const configured = lookupRule(policy.rules, dealType, party.role, criterion);
  if (configured) return configured;

  // 5. Platform default (auxiliary roles stay optional).
  return lookupRule(DEFAULT_ANALYSIS_POLICY.rules, dealType, party.role, criterion) ?? "optional";
}

export function getPartyCriterionRequirements(
  deal: Pick<DealDTO, "type" | "parties" | "analysis_overrides">,
  party: PartyDTO,
  policy: AnalysisPolicyDTO = DEFAULT_ANALYSIS_POLICY,
): Record<AnalysisCriterion, AnalysisRequirement> {
  const out = {} as Record<AnalysisCriterion, AnalysisRequirement>;
  for (const criterion of ANALYSIS_CRITERIA) {
    out[criterion] = resolvePartyCriterionRequirement(deal, party, criterion, policy);
  }
  return out;
}

export interface SpouseInheritanceInfo {
  principalId: string;
  principalName: string;
  principalRole: PartyRole;
  dealType: DealType;
  label: string;
  contextHint: string;
}

/** Describes why a spouse inherits criteria requirements (sale patrimonial vs. rent household composition). */
export function getSpouseInheritanceInfo(
  deal: Pick<DealDTO, "type" | "parties">,
  party: PartyDTO,
  policy: AnalysisPolicyDTO = DEFAULT_ANALYSIS_POLICY,
): SpouseInheritanceInfo | null {
  const dealType: DealType = deal.type === "RENT" ? "RENT" : "SALE";
  if (party.role !== "spouse" || !spouseInheritsForDealType(policy, dealType)) return null;
  const principal = party.spouse_of_party_id
    ? (deal.parties ?? []).find((p) => p.id === party.spouse_of_party_id)
    : undefined;
  if (!principal) {
    return {
      principalId: "",
      principalName: dealType === "RENT" ? "Inquilino padrão" : "Comprador padrão",
      principalRole: dealType === "RENT" ? "tenant" : "buyer",
      dealType,
      label: dealType === "RENT" ? "Regra padrão de locação" : "Regra padrão de venda",
      contextHint:
        dealType === "RENT"
          ? "Sem titular vinculado — aplica regra padrão de locação com análise independente."
          : "Sem titular vinculado — aplica regra padrão de venda com análise independente.",
    };
  }
  const principalName = principal.name || principal.email || "Titular";
  const isRentIncomeGroup = dealType === "RENT" && (principal.role === "tenant" || principal.role === "guarantor");
  return {
    principalId: principal.id,
    principalName,
    principalRole: principal.role,
    dealType,
    label: `Herdado de ${principalName}`,
    contextHint:
      dealType === "SALE"
        ? "Confusão patrimonial na venda: requer análise independente seguindo os mesmos critérios do titular."
        : isRentIncomeGroup
          ? "Locação com composição de renda e score do casal: análise independente por CPF, somando no núcleo familiar."
          : "Análise independente seguindo os critérios do titular vinculado.",
  };
}

export interface HouseholdComposition {
  principalId: string;
  principalName: string;
  principalRole: PartyRole;
  memberIds: string[];
  memberNames: string[];
  combinedIncome: number;
  incomeMembersCount: number;
  averageScore: number | null;
  scoreValues: number[];
  rentCommitmentPct: number | null;
}

/**
 * In RENT deals, linked spouses of tenants/guarantors keep independent due
 * diligence records while composing household income and combined credit view.
 */
export function computeHouseholdCompositions(
  deal: Pick<DealDTO, "type" | "value" | "parties">,
): HouseholdComposition[] {
  if (deal.type !== "RENT") return [];
  const parties = (deal.parties ?? []).filter((p) => p.role !== "witness");
  const spousesByPrincipal = new Map<string, PartyDTO[]>();
  for (const p of parties) {
    if (p.role !== "spouse" || !p.spouse_of_party_id) continue;
    const list = spousesByPrincipal.get(p.spouse_of_party_id) ?? [];
    list.push(p);
    spousesByPrincipal.set(p.spouse_of_party_id, list);
  }

  const groups: HouseholdComposition[] = [];
  for (const principal of parties) {
    if (principal.role !== "tenant" && principal.role !== "guarantor") continue;
    const linkedSpouses = spousesByPrincipal.get(principal.id);
    if (!linkedSpouses || linkedSpouses.length === 0) continue;

    const members = [principal, ...linkedSpouses];
    let combinedIncome = 0;
    let incomeMembersCount = 0;
    const scoreValues: number[] = [];

    for (const member of members) {
      const inc = Number(member.due_diligence?.monthly_income);
      if (Number.isFinite(inc) && inc > 0) {
        combinedIncome += inc;
        incomeMembersCount++;
      }
      const sc = Number(member.due_diligence?.score_serasa);
      if (Number.isFinite(sc) && sc > 0) {
        scoreValues.push(sc);
      }
    }

    const rentCommitmentPct =
      combinedIncome > 0 && deal.value > 0
        ? Math.round((deal.value / combinedIncome) * 100)
        : null;
    const averageScore =
      scoreValues.length > 0
        ? Math.round(scoreValues.reduce((sum, n) => sum + n, 0) / scoreValues.length)
        : null;

    groups.push({
      principalId: principal.id,
      principalName: principal.name || principal.email || "Titular",
      principalRole: principal.role,
      memberIds: members.map((m) => m.id),
      memberNames: members.map((m) => m.name || m.email || "Parte"),
      combinedIncome,
      incomeMembersCount,
      averageScore,
      scoreValues,
      rentCommitmentPct,
    });
  }
  return groups;
}

/**
 * Counts required criteria (plus any optional criterion that was rejected) and
 * treats waived criteria as resolved rather than missing/pending.
 */
export function summarizeDealAnalysisBadge(
  deal: Pick<DealDTO, "type" | "parties" | "analysis_overrides" | "due_diligence">,
  policy: AnalysisPolicyDTO = DEFAULT_ANALYSIS_POLICY,
): {
  requiredTotal: number;
  requiredSatisfied: number;
  waivedCount: number;
  hasRejected: boolean;
} {
  const parties = (deal.parties ?? []).filter((p) => p.role !== "witness");
  let requiredTotal = 0;
  let requiredSatisfied = 0;
  let waivedCount = 0;
  let hasRejected = (deal.due_diligence?.status ?? "").toUpperCase() === "REJECTED";

  for (const party of parties) {
    const dd = party.due_diligence;
    if ((dd?.status ?? "").toUpperCase() === "REJECTED") hasRejected = true;
    const reqs = getPartyCriterionRequirements(deal, party, policy);
    for (const criterion of ANALYSIS_CRITERIA) {
      const reviewStatus = dd?.criteria?.[criterion]?.status;
      if (reviewStatus === "rejected") hasRejected = true;
      if (reqs[criterion] !== "required") continue;
      requiredTotal++;
      const rawValue =
        criterion === "score"
          ? dd?.score_serasa
          : criterion === "cnd"
            ? dd?.cnd_status
            : criterion === "legal_opinion"
              ? dd?.legal_opinion
              : dd?.monthly_income;
      const hasValue = rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== "";
      if (reviewStatus === "waived") {
        waivedCount++;
        requiredSatisfied++;
      } else if (reviewStatus !== "rejected" && hasValue) {
        requiredSatisfied++;
      }
    }
  }
  return { requiredTotal, requiredSatisfied, waivedCount, hasRejected };
}
