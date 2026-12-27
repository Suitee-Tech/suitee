import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FinanceDashboard from "./FinanceDashboard";

vi.mock("../context/LeadsContext", () => ({
  useLeadsContext: () => ({ leads: [] }),
}));

vi.mock("../components/finance/KpisCards", () => ({ KpisCards: () => null }));
vi.mock("../components/finance/FinancialPositionCard", () => ({
  FinancialPositionCard: () => null,
}));
vi.mock("../components/finance/DRETable", () => ({ DRETable: () => null }));
vi.mock("../components/finance/CashflowChart", () => ({ CashflowChart: () => null }));
vi.mock("../components/finance/OwnerStatementPanel", () => ({
  OwnerStatementPanel: () => null,
}));

vi.mock("../hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({
    loading: false,
    error: null,
    retry: vi.fn(),
    data: {
      kpis: null,
      dre: null,
      cashflow: null,
      guaranteeCommissions: {
        total_cents: 15000,
        contracts_count: 1,
        rows: [
          {
            guarantee_type: "SEGURO_FIANCA",
            provider_name: "Porto Seguro",
            commission_kind: "UPFRONT",
            contracts_count: 1,
            total_cents: 15000,
          },
        ],
      },
    },
  }),
}));

describe("FinanceDashboard — comissões acessórias 3.1.05", () => {
  it("exibe o rótulo em português da modalidade em vez do enum bruto", () => {
    render(<FinanceDashboard />);

    expect(screen.getByText("Seguro-fiança")).toBeInTheDocument();
    expect(screen.queryByText("SEGURO_FIANCA")).not.toBeInTheDocument();
    expect(screen.getByText("Porto Seguro")).toBeInTheDocument();
  });
});
