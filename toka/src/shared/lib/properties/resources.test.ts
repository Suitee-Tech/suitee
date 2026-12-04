import { describe, expect, it } from "vitest";
import type { Property } from "../../data";
import type { Commission } from "../../services/commission.service";
import type { DealDTO } from "../../services/deal.service";
import type { OwnerHistoryEntryDTO, PriceHistoryEntryDTO } from "../../services/property.service";
import {
  aggregatePropertyDealBrokers,
  classifyContractModality,
  computePriceHistorySummary,
  formatSignedCurrencyDelta,
  formatSignedPctDelta,
  resolveOwnerHistoryEntries,
} from "./resources";

describe("property resources helpers", () => {
  it("calculates price increases, reductions and net delta accurately", () => {
    const history: PriceHistoryEntryDTO[] = [
      {
        id: "h1",
        property_id: "p1",
        price_kind: "sale",
        new_amount: 500000,
        delta_amount: 0,
        currency: "BRL",
        source: "create",
        recorded_at: "2026-01-01T10:00:00Z",
      },
      {
        id: "h2",
        property_id: "p1",
        price_kind: "sale",
        previous_amount: 500000,
        new_amount: 550000,
        delta_amount: 50000,
        delta_pct: 10,
        currency: "BRL",
        source: "update",
        recorded_at: "2026-02-01T10:00:00Z",
      },
      {
        id: "h3",
        property_id: "p1",
        price_kind: "sale",
        previous_amount: 550000,
        new_amount: 525000,
        delta_amount: -25000,
        delta_pct: -4.55,
        currency: "BRL",
        source: "update",
        recorded_at: "2026-03-01T10:00:00Z",
      },
    ];

    const summary = computePriceHistorySummary(history, "sale", 525000, 500000);
    expect(summary).not.toBeNull();
    expect(summary?.initialAmount).toBe(500000);
    expect(summary?.currentAmount).toBe(525000);
    expect(summary?.totalDeltaAmount).toBe(25000);
    expect(summary?.totalDeltaPct).toBeCloseTo(5, 3);
    expect(summary?.totalIncreasedAmount).toBe(50000);
    expect(summary?.increasesCount).toBe(1);
    expect(summary?.totalDecreasedAmount).toBe(25000);
    expect(summary?.decreasesCount).toBe(1);
    expect(summary?.entries.map((e) => e.id)).toEqual(["h3", "h2", "h1"]);
  });

  it("synthesizes summary from originalAmount when price history array is empty", () => {
    const summary = computePriceHistorySummary([], "rent", 2700, 3000);
    expect(summary).not.toBeNull();
    expect(summary?.initialAmount).toBe(3000);
    expect(summary?.currentAmount).toBe(2700);
    expect(summary?.totalDeltaAmount).toBe(-300);
    expect(summary?.totalDeltaPct).toBeCloseTo(-10, 3);
    expect(summary?.totalDecreasedAmount).toBe(300);
    expect(summary?.decreasesCount).toBe(1);
  });

  it("formats signed currency and percentage deltas in pt-BR", () => {
    expect(formatSignedCurrencyDelta(50000)).toContain("+R$");
    expect(formatSignedCurrencyDelta(50000)).toContain("50.000");
    expect(formatSignedCurrencyDelta(-25000)).toContain("-R$");
    expect(formatSignedCurrencyDelta(-25000)).toContain("25.000");
    expect(formatSignedPctDelta(10.5)).toBe("+10,5%");
    expect(formatSignedPctDelta(-4.2)).toBe("-4,2%");
    expect(formatSignedPctDelta(null)).toBe("—");
  });

  it("classifies contract modalities into sale and rent", () => {
    expect(classifyContractModality({ type: "venda" })).toBe("sale");
    expect(classifyContractModality({ type: "sale" })).toBe("sale");
    expect(classifyContractModality({ type: "locacao" })).toBe("rent");
    expect(classifyContractModality({ type: "rent" })).toBe("rent");
    expect(classifyContractModality({ type: undefined })).toBe("other");
  });

  it("orders current owners first and preserves historical owners", () => {
    const ownerHistory: OwnerHistoryEntryDTO[] = [
      {
        id: "o-old",
        property_id: "p1",
        lead_id: "lead-1",
        owner_name: "Maria Antiga",
        owner_type: "person",
        started_at: "2024-01-01T00:00:00Z",
        ended_at: "2026-03-01T00:00:00Z",
        is_current: false,
        reason: "sale_closed",
        deal_id: "deal-1",
        contract_id: "ct-1",
        created_at: "2024-01-01T00:00:00Z",
      },
      {
        id: "o-new",
        property_id: "p1",
        lead_id: "lead-2",
        owner_type: "person",
        percentage: 100,
        started_at: "2026-03-01T00:00:00Z",
        is_current: true,
        reason: "sale_closed",
        deal_id: "deal-1",
        contract_id: "ct-1",
        created_at: "2026-03-01T00:00:00Z",
      },
    ];

    const resolved = resolveOwnerHistoryEntries({
      ownerHistory,
      property: { id: "p1" } as Property,
      resolveLeadName: (id) => (id === "lead-2" ? "João Comprador" : id || ""),
    });

    expect(resolved.map((o) => [o.ownerName, o.isCurrent])).toEqual([
      ["João Comprador", true],
      ["Maria Antiga", false],
    ]);
  });

  it("aggregates deal brokers, participations and commissions without duplication", () => {
    const deals: DealDTO[] = [
      {
        id: "deal-1",
        display_id: "NEG-001",
        type: "SALE",
        status: "CONVERTED",
        property_id: "p1",
        owner_id: "o1",
        customer_id: "c1",
        broker_id: "broker-1",
        broker_participations: [
          { broker_id: "broker-1", role: "fechamento", percentage: 70 },
          { broker_id: "broker-2", role: "captador", percentage: 30 },
        ],
        value: 600000,
        commission: 30000,
        created_at: "2026-04-01T10:00:00Z",
        updated_at: "2026-04-05T10:00:00Z",
        tenant_id: "t1",
      },
    ];

    const commissions: Commission[] = [
      {
        id: "comm-1",
        deal_id: "deal-1",
        broker_id: "broker-1",
        role: "fechamento",
        percentage: 70,
        amount: 21000,
        currency: "BRL",
        status: "PAID",
        created_at: "2026-04-05T10:00:00Z",
        updated_at: "2026-04-05T10:00:00Z",
        tenant_id: "t1",
      },
    ];

    const groups = aggregatePropertyDealBrokers({
      deals,
      commissions,
      resolveBrokerName: (id) => (id === "broker-1" ? "Carlos Silva" : "Ana Souza"),
    });

    expect(groups).toHaveLength(1);
    expect(groups[0].brokers).toHaveLength(2);
    expect(groups[0].brokers[0]).toMatchObject({
      brokerId: "broker-1",
      brokerName: "Carlos Silva",
      roles: ["fechamento", "responsavel"],
      percentage: 70,
      commissionAmount: 21000,
      commissionStatus: "PAID",
    });
    expect(groups[0].brokers[1]).toMatchObject({
      brokerId: "broker-2",
      brokerName: "Ana Souza",
      roles: ["captador"],
      percentage: 30,
    });
  });
});
