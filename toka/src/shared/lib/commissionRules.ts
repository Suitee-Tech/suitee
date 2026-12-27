import type { CommissionDealType, CommissionRole, CommissionRule } from "../services/commissionRules.service";

export const EDITABLE_COMMISSION_ROLES: CommissionRole[] = [
  "captador",
  "co_captador",
  "visitador",
  "atendente",
  "fechamento",
];

export const COMMISSION_ROLES: CommissionRole[] = [
  ...EDITABLE_COMMISSION_ROLES,
  "imobiliaria",
];

export const DEFAULT_ROLE_PERCENTAGES_BY_DEAL_TYPE: Record<CommissionDealType, Record<CommissionRole, number>> = {
  SALE: {
    captador: 30,
    co_captador: 0,
    visitador: 20,
    atendente: 0,
    fechamento: 50,
    imobiliaria: 0,
  },
  RENT: {
    captador: 0,
    co_captador: 0,
    visitador: 0,
    atendente: 0,
    fechamento: 100,
    imobiliaria: 0,
  },
};

export function defaultCommissionRulesForDealType(
  dealType: CommissionDealType,
  tenantId = "",
): CommissionRule[] {
  const defaults = DEFAULT_ROLE_PERCENTAGES_BY_DEAL_TYPE[dealType];
  return COMMISSION_ROLES.map((role) => ({
    tenant_id: tenantId,
    deal_type: dealType,
    role,
    default_percentage: defaults[role],
  }));
}

export interface CommissionDistribution {
  nonAgencyPercentage: number;
  agencyPercentage: number;
  totalPercentage: number;
  overallocated: boolean;
}

const roundPercentage = (value: number) => Math.round(value * 10_000) / 10_000;

export function commissionRulePercentage(
  rules: CommissionRule[],
  role: CommissionRole,
): number {
  return rules.find((rule) => rule.role === role)?.default_percentage ?? 0;
}

export function calculateCommissionDistribution(
  rules: CommissionRule[],
): CommissionDistribution {
  const nonAgencyPercentage = roundPercentage(
    EDITABLE_COMMISSION_ROLES.reduce(
      (sum, role) => sum + commissionRulePercentage(rules, role),
      0,
    ),
  );
  const overallocated = nonAgencyPercentage > 100;
  const agencyPercentage =
    nonAgencyPercentage > 0 && !overallocated
      ? roundPercentage(100 - nonAgencyPercentage)
      : 0;

  return {
    nonAgencyPercentage,
    agencyPercentage,
    totalPercentage: roundPercentage(nonAgencyPercentage + agencyPercentage),
    overallocated,
  };
}

export function buildCommissionRulesPayload(rules: CommissionRule[]) {
  const distribution = calculateCommissionDistribution(rules);
  return COMMISSION_ROLES.map((role) => ({
    role,
    default_percentage:
      role === "imobiliaria"
        ? distribution.agencyPercentage
        : commissionRulePercentage(rules, role),
  }));
}
