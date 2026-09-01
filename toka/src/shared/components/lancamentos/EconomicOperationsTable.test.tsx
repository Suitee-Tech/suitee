import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { EconomicOperation } from "../../lib/lancamentos/presentation";
import type { Lancamento } from "../../lib/lancamentos/types";
import { EconomicOperationsTable } from "./EconomicOperationsTable";

const base = {
  status: "pendente",
  amount: 3200,
  currency: "BRL",
  counterparty: { kind: "tenant", label: "Inquilino" },
  origin: { entity_kind: "contract", entity_id: "contract-rent", label: "Locação" },
  timeline_summary: {},
  presentation: {
    operation_key: "batch:rent-1",
    operation_title: "Locação · Apartamento Ipês",
    operation_subtitle: "Contrato #contract · Competência 2026-09",
    contract_id: "contract-rent",
    flow: "rent",
  },
  permissions_required: ["finance:read"],
  created_at: "2026-09-01T10:00:00Z",
  updated_at: "2026-09-01T10:00:00Z",
} as const;

const receipt = {
  ...base,
  id: "receipt-1",
  kind: "transaction",
  kind_data: {
    transaction_type: "receita",
    direction: "entrada",
    manual: false,
  },
  source: {},
} as unknown as Lancamento;

const commission = {
  ...base,
  id: "commission-1",
  kind: "commission",
  counterparty: { kind: "broker", label: "Tiago Santini" },
  kind_data: {
    deductions_total: 0,
    participant_id: "broker-1",
    split_origin: "desconhecido",
    funding_required_cents: 320000,
    funded_amount_cents: 0,
    funding_outstanding_cents: 320000,
  },
  source: {},
} as unknown as Lancamento;

const operation: EconomicOperation = {
  key: "batch:rent-1",
  title: "Locação · Apartamento Ipês",
  subtitle: "Contrato #contract · Competência 2026-09",
  items: [receipt, commission],
  primary: receipt,
  latestAt: receipt.updated_at,
  amount: 3200,
  openCount: 2,
  divergenceCount: 0,
  breakdown: {
    flow: "rent",
    gross: 3200,
    ownerPayable: 0,
    commissionPayable: 3200,
    partnerPayable: 0,
    agencyRevenue: 0,
    discounts: 0,
    rental: {
      allocationState: "unlinked",
      chargedTotal: 3200,
      receivedTotal: 0,
      openTotal: 3200,
      baseRent: 0,
      includedCharges: 0,
      separateCharges: 0,
      adminFee: undefined,
      agencyExpenses: undefined,
      agencyNet: undefined,
      ownerExpenses: 0,
      intermediationRequired: 3200,
      intermediationFunded: 0,
      intermediationOutstanding: 3200,
      components: [],
    },
  },
};

describe("EconomicOperationsTable rental UX", () => {
  it("separa valor informado, obrigação de intermediação e saldos ainda não apurados", () => {
    const onOpenRentalPlan = vi.fn();
    render(
      <EconomicOperationsTable
        operations={[operation]}
        onSelect={vi.fn()}
        onOpenRentalPlan={onOpenRentalPlan}
      />,
    );

    expect(screen.getByText("Destino do recebimento")).toBeInTheDocument();
    expect(screen.getByText("Intermediação é uma obrigação vinculada — não é uma segunda entrada")).toBeInTheDocument();
    expect(screen.getAllByText("A apurar").length).toBeGreaterThan(1);
    expect(screen.getByText("Recebimento sem composição mensal reconciliada")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Locação · Apartamento Ipês/ }));
    expect(screen.getByText("Obrigação contratual · não somar como nova saída")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Revisar plano da locação/ }));
    expect(onOpenRentalPlan).toHaveBeenCalledWith("contract-rent");
  });
});
