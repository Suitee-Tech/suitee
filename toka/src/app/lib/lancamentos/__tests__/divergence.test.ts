import { describe, expect, it } from "vitest";

import {
  computeDivergence,
  describeDivergence,
  hasDivergence,
} from "../divergence";
import type {
  ChargeLancamento,
  CommissionLancamento,
  TransferLancamento,
} from "../types";

function chargeLanc(
  over: Partial<ChargeLancamento> & {
    kind_data?: Partial<ChargeLancamento["kind_data"]>;
  } = {},
): ChargeLancamento {
  return {
    id: "ch-1",
    kind: "charge",
    status: over.status ?? "pago",
    amount: over.amount ?? 1000,
    currency: "BRL",
    counterparty: { kind: "tenant", label: "Locatário" },
    origin: { entity_kind: "contract" },
    timeline_summary: {},
    permissions_required: ["finance:read"],
    created_at: "",
    updated_at: "",
    kind_data: {
      reminders_count: 0,
      paid_amount: 1000,
      ...(over.kind_data ?? {}),
    },
    source: {},
    ...over,
  };
}

describe("hasDivergence — charge", () => {
  it("returns false when paid_amount matches amount", () => {
    expect(
      hasDivergence(chargeLanc({ amount: 1000, kind_data: { reminders_count: 0, paid_amount: 1000 } })),
    ).toBe(false);
  });

  it("tolerates rounding noise under 1 centavo", () => {
    expect(
      hasDivergence(
        chargeLanc({ amount: 1000, kind_data: { reminders_count: 0, paid_amount: 1000.009 } }),
      ),
    ).toBe(false);
  });

  it("flags overpayment beyond tolerance", () => {
    expect(
      hasDivergence(
        chargeLanc({ amount: 1000, kind_data: { reminders_count: 0, paid_amount: 1050 } }),
      ),
    ).toBe(true);
  });

  it("flags underpayment beyond tolerance", () => {
    expect(
      hasDivergence(
        chargeLanc({ amount: 1000, kind_data: { reminders_count: 0, paid_amount: 980 } }),
      ),
    ).toBe(true);
  });

  it("never flags charges that haven't settled yet", () => {
    expect(
      hasDivergence(
        chargeLanc({
          status: "pendente",
          amount: 1000,
          kind_data: { reminders_count: 0, paid_amount: 500 },
        }),
      ),
    ).toBe(false);
    expect(
      hasDivergence(
        chargeLanc({
          status: "vencido",
          amount: 1000,
          kind_data: { reminders_count: 0, paid_amount: 0 },
        }),
      ),
    ).toBe(false);
  });

  it("never flags when paid_amount is absent (incomplete data)", () => {
    expect(
      hasDivergence(
        chargeLanc({
          amount: 1000,
          kind_data: { reminders_count: 0, paid_amount: undefined },
        }),
      ),
    ).toBe(false);
  });
});

describe("hasDivergence — non-charge kinds (Fase 4 baseline)", () => {
  it("returns false for commission for now", () => {
    const commission: CommissionLancamento = {
      id: "co-1",
      kind: "commission",
      status: "pago",
      amount: 500,
      currency: "BRL",
      counterparty: { kind: "broker", label: "Corretor" },
      origin: { entity_kind: "deal" },
      timeline_summary: {},
      permissions_required: ["finance:read"],
      created_at: "",
      updated_at: "",
      kind_data: {
        deductions_total: 0,
        participant_id: "b1",
        split_origin: "desconhecido",
      },
      source: {},
    };
    expect(hasDivergence(commission)).toBe(false);
  });

  it("returns false for transfer for now", () => {
    const transfer: TransferLancamento = {
      id: "tr-1",
      kind: "transfer",
      status: "processado",
      amount: 2000,
      currency: "BRL",
      counterparty: { kind: "owner", label: "Proprietário" },
      origin: { entity_kind: "contract" },
      timeline_summary: {},
      permissions_required: ["finance:read"],
      created_at: "",
      updated_at: "",
      kind_data: {
        admin_fee_amount: 0,
        admin_fee_percent: 0,
        maintenance_deductions: 0,
        other_deductions: 0,
        gross_rent: 2000,
        history_count: 0,
      },
      source: {},
    };
    expect(hasDivergence(transfer)).toBe(false);
  });
});

describe("computeDivergence", () => {
  it("returns full info with positive delta on overpayment", () => {
    const info = computeDivergence(
      chargeLanc({ amount: 1000, kind_data: { reminders_count: 0, paid_amount: 1050 } }),
    );
    expect(info).toEqual({ delta: 50, expected: 1000, received: 1050 });
  });

  it("returns full info with negative delta on underpayment", () => {
    const info = computeDivergence(
      chargeLanc({ amount: 1000, kind_data: { reminders_count: 0, paid_amount: 980 } }),
    );
    expect(info).toEqual({ delta: -20, expected: 1000, received: 980 });
  });

  it("returns null when no divergence", () => {
    expect(
      computeDivergence(
        chargeLanc({ amount: 1000, kind_data: { reminders_count: 0, paid_amount: 1000 } }),
      ),
    ).toBeNull();
  });
});

describe("describeDivergence", () => {
  it("formats overpayment with + sign and BRL", () => {
    expect(
      describeDivergence({ delta: 50, expected: 1000, received: 1050 }),
    ).toMatch(/Diverg[êe]ncia \+R\$\s?50,00/);
  });

  it("formats underpayment with minus sign", () => {
    expect(
      describeDivergence({ delta: -20, expected: 1000, received: 980 }),
    ).toMatch(/Diverg[êe]ncia .R\$\s?20,00/);
  });
});
