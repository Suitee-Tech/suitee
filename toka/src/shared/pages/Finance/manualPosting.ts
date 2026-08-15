import type {
  CreateTransactionBatchItem,
  ManualCommissionBatchItem,
} from "../../services/transaction.service";

const ATTEMPT_STORAGE_VERSION = 1 as const;
const ATTEMPT_STORAGE_PREFIX = "finance_manual_posting_attempts";

export type ManualPostingAttempt = {
  intentFingerprint: string;
  operationID: string;
  createdAt: number;
  items: CreateTransactionBatchItem[];
  commissions: ManualCommissionBatchItem[];
};

type ManualPostingAttemptEnvelope = {
  version: typeof ATTEMPT_STORAGE_VERSION;
  attempts: ManualPostingAttempt[];
};

export function manualPostingAttemptStorageKey(tenantID: string): string {
  const tenant = tenantID.trim();
  if (!tenant) throw new Error("tenant is required to persist a financial posting attempt");
  return `${ATTEMPT_STORAGE_PREFIX}:v${ATTEMPT_STORAGE_VERSION}:${encodeURIComponent(tenant)}`;
}

export function localPostingDate(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function manualPostingIntentFingerprint(
  items: CreateTransactionBatchItem[],
  commissions: ManualCommissionBatchItem[],
): string {
  return JSON.stringify({
    items: items.map(({ date: _date, ...economicFields }) => economicFields),
    commissions,
  });
}

export function allocateCentsByPercentage(totalCents: number, percentages: number[]): number[] {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new Error("total cents must be a non-negative safe integer");
  }
  if (percentages.length === 0) return [];
  if (percentages.some((percentage) => !Number.isFinite(percentage) || percentage <= 0)) {
    throw new Error("distribution percentages must be positive and finite");
  }
  const totalPercentage = percentages.reduce((sum, percentage) => sum + percentage, 0);
  if (!Number.isFinite(totalPercentage) || totalPercentage <= 0) {
    throw new Error("distribution percentage total must be positive");
  }

  const exact = percentages.map((percentage) => (totalCents * percentage) / totalPercentage);
  const allocated = exact.map(Math.floor);
  let remainder = totalCents - allocated.reduce((sum, cents) => sum + cents, 0);
  const remainderOrder = exact
    .map((value, index) => ({ index, fraction: value - allocated[index] }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (let i = 0; i < remainder; i += 1) {
    allocated[remainderOrder[i % remainderOrder.length].index] += 1;
  }
  return allocated;
}

function isBatchItem(value: unknown): value is CreateTransactionBatchItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<CreateTransactionBatchItem>;
  return typeof item.contract_id === "string" &&
    typeof item.type === "string" &&
    typeof item.description === "string" &&
    typeof item.value === "number" && Number.isFinite(item.value) &&
    typeof item.date === "string";
}

function isCommission(value: unknown): value is ManualCommissionBatchItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ManualCommissionBatchItem>;
  return typeof item.deal_id === "string" &&
    typeof item.broker_id === "string" &&
    typeof item.amount === "number" && Number.isFinite(item.amount);
}

function isAttempt(value: unknown): value is ManualPostingAttempt {
  if (!value || typeof value !== "object") return false;
  const attempt = value as Partial<ManualPostingAttempt>;
  if (typeof attempt.intentFingerprint !== "string" ||
      typeof attempt.operationID !== "string" ||
      typeof attempt.createdAt !== "number" ||
      !Array.isArray(attempt.items) || !attempt.items.every(isBatchItem) ||
      !Array.isArray(attempt.commissions) || !attempt.commissions.every(isCommission)) {
    return false;
  }
  return manualPostingIntentFingerprint(attempt.items, attempt.commissions) === attempt.intentFingerprint;
}

function readEnvelope(tenantID: string, storage: Storage): ManualPostingAttemptEnvelope {
  const key = manualPostingAttemptStorageKey(tenantID);
  const raw = storage.getItem(key);
  if (!raw) return { version: ATTEMPT_STORAGE_VERSION, attempts: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<ManualPostingAttemptEnvelope>;
    if (parsed.version !== ATTEMPT_STORAGE_VERSION ||
        !Array.isArray(parsed.attempts) ||
        !parsed.attempts.every(isAttempt)) {
      throw new Error("invalid manual posting attempt envelope");
    }
    return parsed as ManualPostingAttemptEnvelope;
  } catch (error) {
    // An unreadable record may represent a request whose response was lost.
    // Deleting it and minting a new key could duplicate a committed posting,
    // so persistence corruption is deliberately fail-closed.
    const detail = error instanceof Error ? `: ${error.message}` : "";
    throw new Error(`stored manual posting attempts are invalid${detail}`);
  }
}

export function findManualPostingAttempt(
  tenantID: string,
  intentFingerprint: string,
  storage: Storage = globalThis.localStorage,
): ManualPostingAttempt | null {
  return readEnvelope(tenantID, storage).attempts.find(
    (attempt) => attempt.intentFingerprint === intentFingerprint,
  ) ?? null;
}

export function persistManualPostingAttempt(
  tenantID: string,
  attempt: ManualPostingAttempt,
  storage: Storage = globalThis.localStorage,
): void {
  if (!isAttempt(attempt)) throw new Error("invalid manual posting attempt");
  const envelope = readEnvelope(tenantID, storage);
  const attempts = envelope.attempts.filter(
    (existing) => existing.intentFingerprint !== attempt.intentFingerprint,
  );
  attempts.push(attempt);
  storage.setItem(
    manualPostingAttemptStorageKey(tenantID),
    JSON.stringify({ version: ATTEMPT_STORAGE_VERSION, attempts }),
  );
}

export function clearManualPostingAttempt(
  tenantID: string,
  intentFingerprint: string,
  storage: Storage = globalThis.localStorage,
): void {
  const envelope = readEnvelope(tenantID, storage);
  const attempts = envelope.attempts.filter(
    (attempt) => attempt.intentFingerprint !== intentFingerprint,
  );
  const key = manualPostingAttemptStorageKey(tenantID);
  if (attempts.length === 0) {
    storage.removeItem(key);
    return;
  }
  storage.setItem(key, JSON.stringify({ version: ATTEMPT_STORAGE_VERSION, attempts }));
}
