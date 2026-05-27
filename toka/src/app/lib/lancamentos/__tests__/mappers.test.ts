import { describe, expect, it } from "vitest";

import type { Charge } from "../../../services/charge.service";
import type { Commission } from "../../../services/commission.service";
import type { OwnerTransfer } from "../../../services/transfer.service";
import type { PayoutOrder } from "../../../services/payoutOrder.service";

import {
  chargeToLancamento,
  commissionToLancamento,
  mapLancamentos,
  payoutOrderToRoyaltyLancamento,
  transferToLancamento,
} from "../mappers";

const baseCharge: Charge = {
  id: "ch-1",
  tenant_id: "t-1",
  contract_id: "co-1",
  tenant_party_id: "p-1",
  owner_id: "o-1",
  property_id: "pr-1",
  type: "RENT",
  description: "Aluguel Maio/2026",
  reference_month: "2026-05",
  amount: 2000,
  late_fee: 0,
  interest: 0,
  discount: 0,
  total_amount: 2000,
  due_date: "2026-05-10",
  status: "PENDING",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-02T00:00:00Z",
};

describe("chargeToLancamento", () => {
  it("maps PENDING into a pendente lancamento with common fields", () => {
    const l = chargeToLancamento(baseCharge);
    expect(l.kind).toBe("charge");
    expect(l.status).toBe("pendente");
    expect(l.amount).toBe(2000);
    expect(l.currency).toBe("BRL");
    expect(l.due_at).toBe("2026-05-10");
    expect(l.origin.entity_kind).toBe("contract");
    expect(l.origin.entity_id).toBe("co-1");
    expect(l.counterparty.kind).toBe("tenant");
    expect(l.counterparty.id).toBe("p-1");
  });

  it("prefers total_amount but falls back to amount", () => {
    const noTotal = { ...baseCharge, total_amount: undefined as unknown as number };
    expect(chargeToLancamento(noTotal).amount).toBe(2000);
  });

  it("preserves the raw charge in source for narrow-and-edit flows", () => {
    const l = chargeToLancamento(baseCharge);
    expect(l.source).toBe(baseCharge);
  });

  it("counts reminders sent", () => {
    const c: Charge = {
      ...baseCharge,
      reminders_sent: [
        { sent_at: "x", channels: ["email"] },
        { sent_at: "y", channels: ["whatsapp"] },
      ],
    };
    expect(chargeToLancamento(c).kind_data.reminders_count).toBe(2);
  });

  it("flags counterparty as desconhecido when tenant_party_id is missing", () => {
    const c: Charge = {
      ...baseCharge,
      tenant_party_id: "" as unknown as string,
    };
    expect(chargeToLancamento(c).counterparty.kind).toBe("desconhecido");
  });

  it("does not flag divergence on a pending charge", () => {
    expect(
      chargeToLancamento(baseCharge).timeline_summary.divergence_flag,
    ).toBe(false);
  });

  it("flags divergence when a paid charge has paid_amount != total_amount", () => {
    const overpaid: Charge = {
      ...baseCharge,
      status: "PAID",
      paid_amount: 2050,
      paid_at: "2026-05-12T00:00:00Z",
    };
    const l = chargeToLancamento(overpaid);
    expect(l.status).toBe("pago");
    expect(l.timeline_summary.divergence_flag).toBe(true);
  });

  it("does not flag divergence on an exact match", () => {
    const exact: Charge = {
      ...baseCharge,
      status: "PAID",
      paid_amount: 2000,
      paid_at: "2026-05-12T00:00:00Z",
    };
    expect(
      chargeToLancamento(exact).timeline_summary.divergence_flag,
    ).toBe(false);
  });
});

const baseCommission: Commission = {
  id: "co-1",
  deal_id: "d-1",
  broker_id: "b-1",
  role: "fechamento",
  percentage: 50,
  amount: 500,
  gross_amount: 600,
  net_amount: 480,
  currency: "BRL",
  status: "APPROVED",
  tenant_id: "t-1",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-03T00:00:00Z",
  deductions: [
    { kind: "IRRF", amount: 75 },
    { kind: "INSS", amount: 45 },
  ],
};

describe("commissionToLancamento", () => {
  it("maps APPROVED to aprovado and sums deductions", () => {
    const l = commissionToLancamento(baseCommission);
    expect(l.status).toBe("aprovado");
    expect(l.kind_data.deductions_total).toBe(120);
    expect(l.kind_data.gross_amount).toBe(600);
    expect(l.net_amount).toBe(480);
    expect(l.counterparty.kind).toBe("broker");
    expect(l.counterparty.id).toBe("b-1");
    expect(l.origin.entity_kind).toBe("deal");
  });

  it("defaults split_origin to desconhecido in Phase 1", () => {
    const l = commissionToLancamento(baseCommission);
    expect(l.kind_data.split_origin).toBe("desconhecido");
  });

  it("zeros deductions_total when array is missing", () => {
    const c = { ...baseCommission, deductions: undefined };
    expect(commissionToLancamento(c).kind_data.deductions_total).toBe(0);
  });
});

const baseTransfer: OwnerTransfer = {
  id: "tr-1",
  tenant_id: "t-1",
  contract_id: "co-1",
  owner_id: "o-1",
  property_id: "pr-1",
  reference_month: "2026-05",
  gross_rent: 3000,
  admin_fee_percent: 10,
  admin_fee_amount: 300,
  maintenance_deductions: 150,
  other_deductions: 50,
  net_amount: 2500,
  status: "APPROVED",
  approved_at: "2026-05-10T12:00:00Z",
  created_at: "2026-05-09T00:00:00Z",
  updated_at: "2026-05-10T12:00:00Z",
  history: [
    { at: "2026-05-09T00:00:00Z", action: "created" },
    { at: "2026-05-10T12:00:00Z", action: "approved" },
  ],
};

describe("transferToLancamento", () => {
  it("maps APPROVED and preserves deductions in kind_data", () => {
    const l = transferToLancamento(baseTransfer);
    expect(l.status).toBe("aprovado");
    expect(l.amount).toBe(3000);
    expect(l.net_amount).toBe(2500);
    expect(l.kind_data.admin_fee_amount).toBe(300);
    expect(l.kind_data.maintenance_deductions).toBe(150);
    expect(l.kind_data.other_deductions).toBe(50);
    expect(l.kind_data.history_count).toBe(2);
    expect(l.counterparty.kind).toBe("owner");
  });

  it("labels last event from history (Aprovado)", () => {
    expect(transferToLancamento(baseTransfer).timeline_summary.last_event_label).toBe(
      "Aprovado",
    );
  });
});

const basePayoutOrder: PayoutOrder = {
  id: "po-1",
  tenant_id: "t-1",
  source_type: "royalty_settlement",
  source_id: "ps-1",
  recipient_type: "royalty_payee",
  recipient_id: "rp-1",
  recipient_label: "Franqueador X",
  amount_cents: 75000,
  currency: "BRL",
  status: "APPROVED",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-04T00:00:00Z",
};

describe("payoutOrderToRoyaltyLancamento", () => {
  it("maps royalty_settlement payouts to royalty lancamentos", () => {
    const l = payoutOrderToRoyaltyLancamento(basePayoutOrder);
    expect(l).not.toBeNull();
    expect(l!.kind).toBe("royalty");
    expect(l!.status).toBe("aprovado");
    expect(l!.amount).toBe(750);
    expect(l!.counterparty.kind).toBe("partner");
    expect(l!.counterparty.label).toBe("Franqueador X");
    expect(l!.permissions_required).toContain("partnerships:read");
  });

  it("returns null for non-royalty payouts (broker/manual)", () => {
    const broker: PayoutOrder = { ...basePayoutOrder, source_type: "manual" };
    expect(payoutOrderToRoyaltyLancamento(broker)).toBeNull();
  });
});

describe("mapLancamentos", () => {
  it("merges all four kinds and filters non-royalty payouts", () => {
    const out = mapLancamentos({
      charges: [baseCharge],
      commissions: [baseCommission],
      transfers: [baseTransfer],
      payouts: [basePayoutOrder, { ...basePayoutOrder, id: "po-2", source_type: "manual" }],
    });
    expect(out).toHaveLength(4);
    const kinds = out.map((l) => l.kind).sort();
    expect(kinds).toEqual(["charge", "commission", "royalty", "transfer"]);
  });
});
