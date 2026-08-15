import { beforeEach, describe, expect, it } from "vitest";
import type { CreateTransactionBatchItem } from "../../services/transaction.service";
import {
  allocateCentsByPercentage,
  clearManualPostingAttempt,
  findManualPostingAttempt,
  localPostingDate,
  manualPostingAttemptStorageKey,
  manualPostingIntentFingerprint,
  persistManualPostingAttempt,
  type ManualPostingAttempt,
} from "./manualPosting";

const items = (date: string): CreateTransactionBatchItem[] => [{
  contract_id: "contract-1",
  type: "receita",
  description: "Receita",
  value: 100.01,
  date,
}];

describe("manual posting durability", () => {
  beforeEach(() => localStorage.clear());

  it("distribui centavos com resto determinístico e conservação exata", () => {
    expect(allocateCentsByPercentage(10_001, [50, 50])).toEqual([5_001, 5_000]);
    expect(allocateCentsByPercentage(10_001, [33.33, 33.33, 33.34])).toEqual([3_333, 3_333, 3_335]);
    expect(allocateCentsByPercentage(10_001, [33.33, 33.33, 33.34]).reduce((a, b) => a + b, 0)).toBe(10_001);
  });

  it("mantém fingerprint econômico e payload/data exatos através de reload", () => {
    const intentFingerprint = manualPostingIntentFingerprint(items("2026-08-13"), []);
    expect(manualPostingIntentFingerprint(items("2026-08-14"), [])).toBe(intentFingerprint);
    const attempt: ManualPostingAttempt = {
      intentFingerprint,
      operationID: "manual-posting:stable",
      createdAt: 1,
      items: items("2026-08-13"),
      commissions: [],
    };
    persistManualPostingAttempt("tenant-a", attempt);

    expect(findManualPostingAttempt("tenant-a", intentFingerprint)).toEqual(attempt);
    expect(findManualPostingAttempt("tenant-b", intentFingerprint)).toBeNull();
    expect(localStorage.getItem(manualPostingAttemptStorageKey("tenant-b"))).toBeNull();
  });

  it("limpa somente a tentativa confirmada e preserva outras pendentes", () => {
    const firstFingerprint = manualPostingIntentFingerprint(items("2026-08-13"), []);
    const secondItems = [{ ...items("2026-08-13")[0], value: 200 }];
    const secondFingerprint = manualPostingIntentFingerprint(secondItems, []);
    persistManualPostingAttempt("tenant-a", {
      intentFingerprint: firstFingerprint,
      operationID: "manual-posting:first",
      createdAt: 1,
      items: items("2026-08-13"),
      commissions: [],
    });
    persistManualPostingAttempt("tenant-a", {
      intentFingerprint: secondFingerprint,
      operationID: "manual-posting:second",
      createdAt: 2,
      items: secondItems,
      commissions: [],
    });

    clearManualPostingAttempt("tenant-a", firstFingerprint);

    expect(findManualPostingAttempt("tenant-a", firstFingerprint)).toBeNull();
    expect(findManualPostingAttempt("tenant-a", secondFingerprint)?.operationID).toBe("manual-posting:second");
  });

  it("usa a data civil local, sem avançar pelo UTC", () => {
    expect(localPostingDate(new Date(2026, 7, 13, 23, 30))).toBe("2026-08-13");
  });

  it("falha fechado quando a tentativa persistida está corrompida", () => {
    localStorage.setItem(manualPostingAttemptStorageKey("tenant-a"), "{invalid");
    expect(() => findManualPostingAttempt("tenant-a", "intent")).toThrow(
      "stored manual posting attempts are invalid",
    );
    expect(localStorage.getItem(manualPostingAttemptStorageKey("tenant-a"))).toBe("{invalid");
  });
});
