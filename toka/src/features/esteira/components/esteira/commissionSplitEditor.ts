import type {
  BrokerParticipation,
  BrokerParticipationRole,
} from "../../../../shared/services/deal.service";

export const COMMISSION_SPLIT_ROLE_ORDER: BrokerParticipationRole[] = [
  "captador",
  "co_captador",
  "visitador",
  "atendente",
  "fechamento",
  "imobiliaria",
];

export const FALLBACK_COMMISSION_ROLE_PERCENTAGES: Record<BrokerParticipationRole, number> = {
  captador: 30,
  co_captador: 0,
  visitador: 20,
  atendente: 0,
  fechamento: 50,
  imobiliaria: 0,
};

export type CommissionRolePercentages = Partial<Record<BrokerParticipationRole, number>>;

export interface CommissionSplitEditorRow {
  rowKey: string;
  role: BrokerParticipationRole;
  brokerId: string;
  percentage: number;
}

export interface CommissionSplitRowsEvaluation {
  sum: number;
  sumOk: boolean;
  hasEmptyBroker: boolean;
  hasDuplicateParticipant: boolean;
  hasRowsChanged: boolean;
  canSaveWithoutCommissionChange: boolean;
}

const PERCENTAGE_TOLERANCE = 0.005;
const SUM_TOLERANCE = 0.02;

export function resolveCommissionRoleDefault(
  role: BrokerParticipationRole,
  rolePercentages: CommissionRolePercentages,
): number {
  if (rolePercentages[role] != null) return rolePercentages[role];
  // When the caller provided any configuration at all, a role left out of it
  // is intentionally not part of the split (get 0), rather than inheriting the
  // generic fallback and silently inflating the sum above 100.
  const hasAnyConfig = Object.keys(rolePercentages).length > 0;
  return hasAnyConfig ? 0 : FALLBACK_COMMISSION_ROLE_PERCENTAGES[role];
}

/**
 * Constrói uma linha para cada participação existente, inclusive quando duas
 * ou mais participações têm o mesmo papel. Para papéis ausentes, acrescenta
 * uma linha vazia com o percentual default configurado.
 */
export function buildCommissionSplitEditorRows(
  existingParticipations: BrokerParticipation[],
  rolePercentages: CommissionRolePercentages,
): CommissionSplitEditorRow[] {
  const editingExistingDistribution = existingParticipations.length > 0;
  return COMMISSION_SPLIT_ROLE_ORDER.flatMap((role) => {
    const roleParticipations = existingParticipations.filter(
      (participation) => participation.role === role,
    );

    if (roleParticipations.length === 0) {
      return [{
        rowKey: `default:${role}`,
        role,
        brokerId: "",
        percentage: editingExistingDistribution
          ? 0
          : resolveCommissionRoleDefault(role, rolePercentages),
      }];
    }

    return roleParticipations.map((participation, roleIndex) => ({
      rowKey: `existing:${role}:${roleIndex}`,
      role,
      brokerId: participation.broker_id ?? "",
      percentage:
        participation.percentage ??
        resolveCommissionRoleDefault(role, rolePercentages),
    }));
  });
}

export function haveCommissionSplitRowsChanged(
  rows: CommissionSplitEditorRow[],
  existingParticipations: BrokerParticipation[],
  rolePercentages: CommissionRolePercentages,
): boolean {
  const initialRows = buildCommissionSplitEditorRows(
    existingParticipations,
    rolePercentages,
  );

  if (rows.length !== initialRows.length) return true;

  return rows.some((row, index) => {
    const initial = initialRows[index];
    if (!initial) return true;

    return (
      row.role !== initial.role ||
      row.brokerId !== initial.brokerId ||
      Math.abs(row.percentage - initial.percentage) > PERCENTAGE_TOLERANCE
    );
  });
}

export function evaluateCommissionSplitRows(
  rows: CommissionSplitEditorRow[],
  existingParticipations: BrokerParticipation[],
  rolePercentages: CommissionRolePercentages,
): CommissionSplitRowsEvaluation {
  const sum = rows.reduce((total, row) => total + row.percentage, 0);
  const sumOk = Math.abs(sum - 100) < SUM_TOLERANCE;
  const hasEmptyBroker = rows.some(
    (row) => row.role !== "imobiliaria" && row.percentage > 0 && !row.brokerId,
  );
  const participantKeys = new Set<string>();
  const hasDuplicateParticipant = rows.some((row) => {
    if (row.role === "imobiliaria" || row.percentage <= 0 || !row.brokerId) return false;
    const key = `${row.brokerId.trim()}\u001f${row.role}`;
    if (participantKeys.has(key)) return true;
    participantKeys.add(key);
    return false;
  });
  const hasRowsChanged = haveCommissionSplitRowsChanged(
    rows,
    existingParticipations,
    rolePercentages,
  );

  return {
    sum,
    sumOk,
    hasEmptyBroker,
    hasDuplicateParticipant,
    hasRowsChanged,
    canSaveWithoutCommissionChange:
      sumOk && !hasEmptyBroker && !hasDuplicateParticipant && hasRowsChanged,
  };
}

export function serializeCommissionSplitRows(
  rows: CommissionSplitEditorRow[],
): BrokerParticipation[] {
  return rows
    .filter(
      (row) => row.percentage > 0 && (row.role === "imobiliaria" || row.brokerId),
    )
    .map((row) => ({
      broker_id: row.brokerId,
      role: row.role,
      percentage: row.percentage,
    }));
}
