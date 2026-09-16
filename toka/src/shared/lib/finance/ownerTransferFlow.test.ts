import { describe, expect, it } from "vitest";
import type { OwnerTransfer } from "../../services/transfer.service";
import {
  getOwnerTransferPresentation,
  hasOwnerTransferSettlementCoverage,
} from "./ownerTransferFlow";

const transfer = (overrides: Partial<OwnerTransfer> = {}): OwnerTransfer => ({
  id: "transfer-1",
  tenant_id: "tenant-1",
  source_charge_id: "charge-1",
  contract_id: "contract-1",
  owner_id: "owner-1",
  property_id: "property-1",
  reference_month: "2026-09",
  gross_rent: 1_000,
  admin_fee_percent: 10,
  admin_fee_amount: 100,
  maintenance_deductions: 0,
  other_deductions: 0,
  net_amount: 900,
  status: "PENDING",
  owner_balance: {
    total_cents: 90_000,
    reserved_cents: 0,
    blocked_cents: 0,
    available_cents: 90_000,
  },
  created_at: "2026-09-01T12:00:00Z",
  updated_at: "2026-09-01T12:00:00Z",
  ...overrides,
});

describe("owner transfer financial flow", () => {
  it("separa aprovação e processamento para um repasse com cobertura", () => {
    expect(getOwnerTransferPresentation(transfer())).toMatchObject({
      status: "Pendente",
      action: "approve",
      settlementReady: true,
    });
    expect(getOwnerTransferPresentation(transfer({ status: "APPROVED" }))).toMatchObject({
      status: "Aprovado",
      action: "process",
      settlementReady: true,
    });
  });

  it("não oferece ação operacional a repasse manual sem composição canônica", () => {
    const manual = transfer({ source_charge_id: undefined, owner_balance: undefined });
    expect(hasOwnerTransferSettlementCoverage(manual)).toBe(false);
    expect(getOwnerTransferPresentation(manual)).toEqual({
      status: "A apurar",
      action: null,
      settlementReady: false,
    });
  });

  it("não aprova quando o saldo disponível diverge do valor líquido", () => {
    const divergent = transfer({
      owner_balance: {
        total_cents: 90_000,
        reserved_cents: 0,
        blocked_cents: 0,
        available_cents: 89_999,
      },
    });
    expect(getOwnerTransferPresentation(divergent).status).toBe("A apurar");
    expect(getOwnerTransferPresentation(divergent).action).toBeNull();
  });

  it("mantém estados terminais somente leitura", () => {
    expect(getOwnerTransferPresentation(transfer({ status: "PROCESSED" }))).toMatchObject({
      status: "Processado",
      action: null,
    });
    expect(getOwnerTransferPresentation(transfer({ status: "CANCELLED" }))).toMatchObject({
      status: "Cancelado",
      action: null,
    });
  });
});

describe("owner transfer settlement coverage (payloads legados)", () => {
  it("calcula available a partir dos buckets quando available_cents não veio", () => {
    const legacy = transfer({
      owner_balance: { total_cents: 90_000, reserved_cents: 10_000, blocked_cents: 0 } as OwnerTransfer["owner_balance"],
    });
    // 90.000 − 10.000 = 80.000 ≠ net 900*100 → ainda A apurar (cobertura
    // exata exige igualdade).
    expect(hasOwnerTransferSettlementCoverage(legacy)).toBe(false);
    const covered = transfer({
      net_amount: 800,
      owner_balance: { total_cents: 90_000, reserved_cents: 10_000, blocked_cents: 0 } as OwnerTransfer["owner_balance"],
    });
    expect(getOwnerTransferPresentation(covered).status).toBe("Pendente");
  });

  it("usa o available do breakdown econômico como último fallback", () => {
    const fallback = transfer({
      owner_balance: undefined,
      economic_breakdown: {
        flow: "sale",
        gross_cents: 100_000,
        owner_payable_cents: 90_000,
        reserved_cents: 0,
        available_cents: 90_000,
        agency_revenue_cents: 10_000,
        commission_payable_cents: 0,
        partner_payable_cents: 0,
        agency_retained_cents: 10_000,
        discount_cents: 0,
        deductions_cents: 0,
      },
    });
    expect(getOwnerTransferPresentation(fallback).status).toBe("Pendente");
  });
});
