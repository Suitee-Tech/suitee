import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ContractGuaranteeCard } from "./ContractGuaranteeCard";

describe("ContractGuaranteeCard", () => {
  const sample = {
    type: "SEGURO_FIANCA",
    legal_category: "SEGURO_FIANCA",
    workflow_status: "GARANTIA_ATIVA",
    payout_mode: "GUARANTEED_PAYOUT",
    provider_name: "Porto Seguro",
    policy_or_ref: "APOLICE-INTERNA-999",
    installments: 12,
    installment_cents: 28000,
    commission_kind: "UPFRONT",
    commission_cents: 15000,
  };

  it("shows internal commission and policy reference in admin variant", () => {
    render(<ContractGuaranteeCard guarantee={sample} />);
    expect(screen.getByText(/Comissão acessória \(3\.1\.05\)/i)).toBeInTheDocument();
    expect(screen.getByText(/APOLICE-INTERNA-999/)).toBeInTheDocument();
    expect(screen.getByText(/Operação \/ Repasse/i)).toBeInTheDocument();
  });

  it("hides internal commission, payout mode, and policy reference in portal variant", () => {
    render(<ContractGuaranteeCard variant="portal" guarantee={sample} />);
    expect(screen.queryByText(/Comissão acessória/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/APOLICE-INTERNA-999/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Operação \/ Repasse/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Porto Seguro/)).toBeInTheDocument();
  });
});
