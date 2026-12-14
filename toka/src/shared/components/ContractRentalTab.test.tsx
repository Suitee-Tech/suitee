import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";

import { ContractStatus, type Contract } from "../contracts/types";
import { chargeService, type Charge } from "../services/charge.service";
import { utilityAccountService } from "../services/utilityAccount.service";
import { inspectionService } from "../services/inspection.service";
import { maintenanceService } from "../services/maintenance.service";
import { ContractRentalTab } from "./ContractRentalTab";

vi.mock("../hooks/useConfirmAction", () => ({
  useConfirmAction: () => vi.fn(async () => true),
}));

const sampleContract: Contract = {
  id: "ctr-1",
  deal_id: "deal-1",
  property_id: "prop-1",
  tenant_id: "tenant-1",
  client: "Maria Locatária",
  type: "locacao",
  content: "",
  value: 2000,
  status: ContractStatus.ACTIVE,
  start_date: "2025-01-01T00:00:00Z",
  end_date: "2027-12-31T00:00:00Z",
  signatories: [],
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-01T00:00:00Z",
};

describe("ContractRentalTab", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(utilityAccountService, "list").mockResolvedValue([]);
    vi.spyOn(inspectionService, "getAll").mockResolvedValue({ data: [] } as any);
    vi.spyOn(maintenanceService, "getAll").mockResolvedValue({ data: [], meta: {} } as any);
  });

  it("exclui cobranças canceladas/estornadas e contabiliza baixas parciais e atrasos", async () => {
    const charges: Charge[] = [
      {
        id: "ch-cancelled",
        tenant_id: "tenant-1",
        owner_id: "owner-1",
        tenant_party_id: "tp-1",
        contract_id: "ctr-1",
        property_id: "prop-1",
        type: "RENT",
        description: "Mês Cancelado",
        reference_month: "2026-01",
        amount: 2000,
        total_amount: 2000,
        late_fee: 0,
        interest: 0,
        discount: 0,
        status: "CANCELLED",
        due_date: "2026-01-10",
        created_at: "2026-01-01",
        updated_at: "2026-01-01",
      },
      {
        id: "ch-reversed",
        tenant_id: "tenant-1",
        owner_id: "owner-1",
        tenant_party_id: "tp-1",
        contract_id: "ctr-1",
        property_id: "prop-1",
        type: "RENT",
        description: "Mês Estornado",
        reference_month: "2026-02",
        amount: 2000,
        total_amount: 2000,
        late_fee: 0,
        interest: 0,
        discount: 0,
        status: "REVERSED",
        due_date: "2026-02-10",
        created_at: "2026-02-01",
        updated_at: "2026-02-01",
      },
      {
        id: "ch-partial",
        tenant_id: "tenant-1",
        owner_id: "owner-1",
        tenant_party_id: "tp-1",
        contract_id: "ctr-1",
        property_id: "prop-1",
        type: "RENT",
        description: "Aluguel Parcial 03/2026",
        reference_month: "2026-03",
        amount: 2000,
        total_amount: 2000,
        paid_amount: 800,
        late_fee: 0,
        interest: 0,
        discount: 0,
        status: "PARTIALLY_PAID",
        due_date: "2099-03-10",
        created_at: "2026-03-01",
        updated_at: "2026-03-01",
      },
      {
        id: "ch-overdue-pending",
        tenant_id: "tenant-1",
        owner_id: "owner-1",
        tenant_party_id: "tp-1",
        contract_id: "ctr-1",
        property_id: "prop-1",
        type: "RENT",
        description: "Aluguel Vencido 04/2025",
        reference_month: "2025-04",
        amount: 500,
        total_amount: 500,
        late_fee: 0,
        interest: 0,
        discount: 0,
        status: "PENDING",
        due_date: "2025-04-10",
        days_overdue: 15,
        created_at: "2025-04-01",
        updated_at: "2025-04-01",
      },
    ];

    vi.spyOn(chargeService, "getAll").mockResolvedValue({ data: charges } as any);

    render(
      <MemoryRouter>
        <ContractRentalTab contract={sampleContract} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/Aluguel Parcial 03\/2026/)).toBeInTheDocument());
    expect(screen.getByText("2 mês(es) projetado(s)")).toBeInTheDocument();
    expect(screen.queryByText("Mês Cancelado")).not.toBeInTheDocument();
    expect(screen.queryByText("Mês Estornado")).not.toBeInTheDocument();
    expect(screen.getByText(/1\.700,00/)).toBeInTheDocument();
    expect(screen.getByText(/800,00/)).toBeInTheDocument();
    expect(screen.getByText("0 paga(s) · 1 parcial(is)")).toBeInTheDocument();
    expect(screen.getByText("Aluguel Vencido 04/2025")).toBeInTheDocument();
  });
});
