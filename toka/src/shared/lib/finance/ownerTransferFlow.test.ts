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
