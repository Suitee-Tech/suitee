import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ownerStatementService, type MonthlyStatement } from "../../services/ownerStatement.service";
import { OwnerStatementPanel } from "./OwnerStatementPanel";

const statement: MonthlyStatement = {
  tenant_id: "imobiliaria-estrela",
  owner_lead_id: "lead-marisa",
  year: 2026,
  month: 8,
  reference_month: "2026-08",
  gross_rent: 5000,
  admin_fee_amount: 400,
  maintenance_deductions: 0,
  other_deductions: 0,
  net_amount: 4600,
  transfers: [
    {
      id: "transfer-aware",
      contract_id: "ctr-palmeiras",
      property_id: "property-palmeiras",
      reference_month: "2026-08",
      gross_rent: 5000,
      admin_fee_amount: 400,
      net_amount: 4600,
      status: "PENDING",
      owner_balance: {
        total_cents: 560000,
        reserved_cents: 100000,
        blocked_cents: 0,
      },
    },
    {
      id: "transfer-legacy",
      contract_id: "ctr-legacy",
      property_id: "property-legacy",
      reference_month: "2026-08",
      gross_rent: 0,
      admin_fee_amount: 0,
      net_amount: 0,
      status: "PROCESSED",
    },
  ],
  generated_at: "2026-08-20T12:00:00.000Z",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OwnerStatementPanel", () => {
  it("mostra somente os bolsões autoritativos e sinaliza repasses legados fora da cobertura", async () => {
    vi.spyOn(ownerStatementService, "getAdmin").mockResolvedValue(statement);
    const user = userEvent.setup();
    render(<OwnerStatementPanel />);

    await user.type(screen.getByLabelText(/ID do proprietário/i), "lead-marisa");
    await user.click(screen.getByRole("button", { name: /gerar extrato/i }));

    await waitFor(() => expect(screen.getByText("Composição econômica dos repasses")).toBeInTheDocument());
    expect(screen.getByText("Total do proprietário").parentElement).toHaveTextContent("R$ 5.600,00");
    expect(screen.getByText("Reservado para encargos").parentElement).toHaveTextContent("R$ 1.000,00");
    expect(screen.getByText("Bloqueado").parentElement).toHaveTextContent("R$ 0,00");
    expect(screen.getByText("Disponível para repasse").parentElement).toHaveTextContent("R$ 4.600,00");
    expect(screen.getByText(/Composição disponível em 1 de 2 repasses/)).toBeInTheDocument();
  });

  it("não fabrica bolsões para demonstrativos legados", async () => {
    vi.spyOn(ownerStatementService, "getAdmin").mockResolvedValue({
      ...statement,
      transfers: statement.transfers.map((transfer) => ({ ...transfer, owner_balance: undefined })),
    });
    const user = userEvent.setup();
    render(<OwnerStatementPanel />);

    await user.type(screen.getByLabelText(/ID do proprietário/i), "lead-marisa");
    await user.click(screen.getByRole("button", { name: /gerar extrato/i }));

    await waitFor(() => expect(screen.getByText("Aluguel bruto")).toBeInTheDocument());
    expect(screen.queryByText("Composição econômica dos repasses")).not.toBeInTheDocument();
    expect(screen.queryByText("Disponível para repasse")).not.toBeInTheDocument();
  });

  it("prefere os agregados autoritativos do demonstrativo quando presentes", async () => {
    vi.spyOn(ownerStatementService, "getAdmin").mockResolvedValue({
      ...statement,
      owner_balance_total: 5600,
      reserved_amount: 1000,
      blocked_amount: 0,
      available_amount: 4600,
      balance_covered_count: 1,
      transfers: statement.transfers.map((transfer) => ({ ...transfer, owner_balance: undefined })),
    });
    const user = userEvent.setup();
    render(<OwnerStatementPanel />);

    await user.type(screen.getByLabelText(/ID do proprietário/i), "lead-marisa");
    await user.click(screen.getByRole("button", { name: /gerar extrato/i }));

    await waitFor(() => expect(screen.getByText("Composição econômica dos repasses")).toBeInTheDocument());
    expect(screen.getByText("Total do proprietário").parentElement).toHaveTextContent("R$ 5.600,00");
    expect(screen.getByText("Disponível para repasse").parentElement).toHaveTextContent("R$ 4.600,00");
    expect(screen.getByText(/Composição disponível em 1 de 2 repasses/)).toBeInTheDocument();
  });
});
