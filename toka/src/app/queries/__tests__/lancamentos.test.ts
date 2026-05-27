import { describe, expect, it } from "vitest";

import { applyFilters, groupByKind } from "../lancamentos";
import {
  chargeToLancamento,
  commissionToLancamento,
  transferToLancamento,
} from "../../lib/lancamentos/mappers";
import type { Charge } from "../../services/charge.service";
import type { Commission } from "../../services/commission.service";
import type { OwnerTransfer } from "../../services/transfer.service";

function makeCharge(over: Partial<Charge> = {}): Charge {
  return {
    id: over.id ?? "ch-1",
    tenant_id: "t-1",
    contract_id: "co-1",
    tenant_party_id: "p-1",
    owner_id: "o-1",
    property_id: "pr-1",
    type: "RENT",
    description: over.description ?? "Aluguel",
    reference_month: "2026-05",
    amount: over.amount ?? 1000,
    late_fee: 0,
    interest: 0,
    discount: 0,
    total_amount: over.amount ?? 1000,
    due_date: over.due_date ?? "2026-05-10",
    status: over.status ?? "PENDING",
    created_at: over.created_at ?? "2026-05-01T00:00:00Z",
    updated_at: over.updated_at ?? "2026-05-02T00:00:00Z",
    ...over,
  };
}

function makeCommission(over: Partial<Commission> = {}): Commission {
  return {
    id: over.id ?? "co-1",
    deal_id: "d-1",
    broker_id: over.broker_id ?? "b-1",
    role: "fechamento",
    amount: over.amount ?? 500,
    currency: "BRL",
    status: over.status ?? "PENDING",
    tenant_id: "t-1",
    created_at: over.created_at ?? "2026-05-01T00:00:00Z",
    updated_at: "2026-05-02T00:00:00Z",
    ...over,
  };
}

function makeTransfer(over: Partial<OwnerTransfer> = {}): OwnerTransfer {
  return {
    id: over.id ?? "tr-1",
    tenant_id: "t-1",
    contract_id: "co-1",
    owner_id: "o-1",
    property_id: "pr-1",
    reference_month: "2026-05",
    gross_rent: over.gross_rent ?? 3000,
    admin_fee_percent: 10,
    admin_fee_amount: 300,
    maintenance_deductions: 0,
    other_deductions: 0,
    net_amount: 2700,
    status: over.status ?? "PENDING",
    created_at: over.created_at ?? "2026-05-01T00:00:00Z",
    updated_at: "2026-05-02T00:00:00Z",
    ...over,
  };
}

describe("applyFilters", () => {
  const lancamentos = [
    chargeToLancamento(makeCharge({ id: "ch-1", status: "PENDING", description: "Aluguel Centro" })),
    chargeToLancamento(makeCharge({ id: "ch-2", status: "PAID", description: "Aluguel Norte" })),
    commissionToLancamento(makeCommission({ id: "co-1", status: "APPROVED" })),
    transferToLancamento(makeTransfer({ id: "tr-1", status: "PROCESSED" })),
  ];

  it("returns everything when filters are empty", () => {
    expect(applyFilters(lancamentos, {})).toHaveLength(4);
  });

  it("filters by kind", () => {
    const out = applyFilters(lancamentos, { kinds: ["charge"] });
    expect(out).toHaveLength(2);
    expect(out.every((l) => l.kind === "charge")).toBe(true);
  });

  it("filters by status", () => {
    const out = applyFilters(lancamentos, { statuses: ["pago", "processado"] });
    expect(out.map((l) => l.id).sort()).toEqual(["ch-2", "tr-1"]);
  });

  it("filters by combined kind + status", () => {
    const out = applyFilters(lancamentos, {
      kinds: ["charge"],
      statuses: ["pendente"],
    });
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("ch-1");
  });

  it("filters by case-insensitive search against id and counterparty.label", () => {
    const out = applyFilters(lancamentos, { search: "CENTRO" });
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("ch-1");
  });

  it("filters by date range against due_at when available", () => {
    const out = applyFilters(lancamentos, {
      from: "2026-05-09",
      to: "2026-05-11",
    });
    // both charges have due_date 2026-05-10; commission/transfer have no due_at
    // and fall back to created_at 2026-05-01 (out of range).
    expect(out.map((l) => l.id).sort()).toEqual(["ch-1", "ch-2"]);
  });

  it("returns empty when no item matches", () => {
    expect(
      applyFilters(lancamentos, { search: "string-improvavel-de-existir" }),
    ).toEqual([]);
  });

  it("filters by counterparty.id (deep link from CounterpartyLancamentosLink)", () => {
    const out = applyFilters(lancamentos, {
      counterparty: { id: "p-1" },
    });
    // both charges share tenant_party_id p-1; commission has broker_id b-1,
    // transfer has owner_id o-1
    expect(out.map((l) => l.id).sort()).toEqual(["ch-1", "ch-2"]);
  });

  it("filters by counterparty.id + kind narrows further", () => {
    const out = applyFilters(lancamentos, {
      counterparty: { id: "b-1", kind: "broker" },
    });
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("commission");
  });

  it("returns empty when counterparty.id matches but kind mismatch", () => {
    const out = applyFilters(lancamentos, {
      counterparty: { id: "p-1", kind: "owner" },
    });
    expect(out).toEqual([]);
  });
});

describe("groupByKind", () => {
  it("partitions lancamentos into the 4 kinds", () => {
    const lancamentos = [
      chargeToLancamento(makeCharge({ id: "ch-1" })),
      chargeToLancamento(makeCharge({ id: "ch-2" })),
      commissionToLancamento(makeCommission({ id: "co-1" })),
      transferToLancamento(makeTransfer({ id: "tr-1" })),
    ];
    const grouped = groupByKind(lancamentos);
    expect(grouped.charge).toHaveLength(2);
    expect(grouped.commission).toHaveLength(1);
    expect(grouped.transfer).toHaveLength(1);
    expect(grouped.royalty).toHaveLength(0);
  });

  it("returns all empty arrays when input is empty", () => {
    const grouped = groupByKind([]);
    expect(grouped.charge).toEqual([]);
    expect(grouped.commission).toEqual([]);
    expect(grouped.transfer).toEqual([]);
    expect(grouped.royalty).toEqual([]);
  });
});
