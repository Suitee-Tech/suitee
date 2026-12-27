import type { Charge } from "../../services/charge.service";

const OPEN_CHARGE_STATUSES = new Set(["PENDING", "OVERDUE", "PARTIALLY_PAID"]);

/**
 * Finds the earliest open RENT charge in the same contract whose competence
 * month (or due date when competence matches) precedes the target charge.
 * Used to warn operators before settling out of order under cash-basis
 * intermediation funding.
 */
export function findEarlierOpenRentCharge(
  target: Charge | null | undefined,
  allCharges: Charge[],
): Charge | null {
  if (!target || String(target.type).toUpperCase() !== "RENT" || !target.contract_id) {
    return null;
  }
  const targetMonth = (target.reference_month || "").trim();
  const targetDue = (target.due_date || "").slice(0, 10);

  let earliest: Charge | null = null;
  for (const ch of allCharges) {
    if (!ch || ch.id === target.id || ch.contract_id !== target.contract_id) continue;
    if (String(ch.type).toUpperCase() !== "RENT") continue;
    if (!OPEN_CHARGE_STATUSES.has(String(ch.status).toUpperCase())) continue;

    const chMonth = (ch.reference_month || "").trim();
    const chDue = (ch.due_date || "").slice(0, 10);
    const isEarlier =
      targetMonth && chMonth && chMonth !== targetMonth
        ? chMonth < targetMonth
        : Boolean(targetDue && chDue && chDue < targetDue);
    if (!isEarlier) continue;

    if (!earliest) {
      earliest = ch;
      continue;
    }
    const earliestMonth = (earliest.reference_month || "").trim();
    const earliestDue = (earliest.due_date || "").slice(0, 10);
    const beforeEarliest =
      earliestMonth && chMonth && chMonth !== earliestMonth
        ? chMonth < earliestMonth
        : Boolean(earliestDue && chDue && chDue < earliestDue);
    if (beforeEarliest) earliest = ch;
  }
  return earliest;
}
