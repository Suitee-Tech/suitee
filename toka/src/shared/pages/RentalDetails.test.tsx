import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, useLocation } from "react-router";
import { RentalDetails } from "./RentalDetails";

const mocks = vi.hoisted(() => ({
  fetchRental: vi.fn(),
  chargesGetAll: vi.fn(),
  maintenanceGetAll: vi.fn(),
  can: vi.fn(() => false),
}));

vi.mock("../rentals/queries", () => ({
  rentalQueryKey: (id: string, tenantId?: string | null) => ["rental", tenantId ?? "no-tenant", id],
  fetchRental: mocks.fetchRental,
}));

vi.mock("../services/charge.service", () => ({
  chargeService: { getAll: mocks.chargesGetAll },
}));

vi.mock("../services/maintenance.service", () => ({
  maintenanceService: { getAll: mocks.maintenanceGetAll },
}));

vi.mock("../context/LeadsContext", () => ({
  useLeadsContext: () => ({
    leads: [
      { id: "lead-tenant", name: "Ariano Suassuna", email: "ariano@email.com" },
      { id: "lead-owner", name: "Cecília Riberiro", email: "cecilia@email.com" },
    ],
  }),
}));

vi.mock("../context/PropertiesContext", () => ({
  usePropertiesContext: () => ({
    properties: [{ id: "prop-1", title: "Lodon Residence", neighborhood: "Bosque da Saúde", city: "São Paulo" }],
  }),
}));

vi.mock("../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({ can: mocks.can }),
}));

vi.mock("../context/AuthContext", () => ({
  useOptionalAuth: () => ({ user: { current_company_id: "comp-1" } }),
}));

vi.mock("../hooks/useContracts", () => ({
  useUtilityAccountsQuery: () => ({ data: [] }),
  useRentalChargeConfigQuery: () => ({ data: null }),
  useDeleteUtilityAccountMutation: () => ({ mutateAsync: vi.fn() }),
  useContractTransfersQuery: () => ({ data: [] }),
  useMarkChargePaidMutation: () => ({ mutateAsync: vi.fn() }),
  useApproveTransferMutation: () => ({ mutateAsync: vi.fn() }),
  useProcessTransferMutation: () => ({ mutateAsync: vi.fn() }),
  useReminderRulesQuery: () => ({ data: [] }),
  useDeleteReminderRuleMutation: () => ({ mutateAsync: vi.fn() }),
  useRunReminderRulesNowMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("../components/ContractRentalTab", () => ({
  RentalInspectionsPanel: () => <div data-testid="rental-inspections-panel" />,
}));

function LocationSpy() {
  const { pathname } = useLocation();
  return <div data-testid="current-path">{pathname}</div>;
}

describe("RentalDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.can.mockReturnValue(false);
    mocks.fetchRental.mockResolvedValue({
      id: "dca018d9-0000-4000-8000-000000000001",
      tenant_id: "comp-1",
      deal_id: "69a41aa0-0000-4000-8000-000000000001",
      contract_id: "8e38ef08-0000-4000-8000-000000000001",
      property_id: "prop-1",
      tenant_lead_id: "lead-tenant",
      owner_lead_id: "lead-owner",
      start_date: "2026-12-13T00:00:00Z",
      end_date: "2029-06-13T00:00:00Z",
      monthly_value_cents: 320000,
      status: "ACTIVE",
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    });
    mocks.chargesGetAll.mockResolvedValue({ data: [] });
    mocks.maintenanceGetAll.mockResolvedValue({ data: [] });
  });

  it("aponta a âncora do breadcrumb para /locacao e navega em client-side", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/locacao/dca018d9-0000-4000-8000-000000000001"]}>
          <Routes>
            <Route path="/locacao/:id" element={<RentalDetails />} />
            <Route path="/locacao" element={<LocationSpy />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const breadcrumbLink = await screen.findByRole("link", { name: "Locações" });
    expect(breadcrumbLink).toHaveAttribute("href", "/locacao");
    expect(breadcrumbLink.getAttribute("href")).not.toBe("/locacoes");

    fireEvent.click(breadcrumbLink);
    expect(await screen.findByTestId("current-path")).toHaveTextContent("/locacao");
  });

  it("organiza cobranças fora de ordem, permite filtrar por status e evita overflow mobile", async () => {
    mocks.can.mockReturnValue(true);
    mocks.chargesGetAll.mockResolvedValue({
      data: [
        {
          id: "chg-2029",
          description: "Aluguel + Encargos",
          type: "RENT",
          reference_month: "2029-01",
          total_amount: 3680,
          due_date: "2029-01-10T00:00:00Z",
          status: "PENDING",
        },
        {
          id: "chg-2027-paid",
          description: "Aluguel + Encargos",
          type: "RENT",
          reference_month: "2027-01",
          total_amount: 3680,
          due_date: "2027-01-10T00:00:00Z",
          status: "PAID",
        },
        {
          id: "chg-2027-overdue",
          description: "Aluguel + Encargos",
          type: "RENT",
          reference_month: "2027-02",
          total_amount: 3680,
          due_date: "2027-02-10T00:00:00Z",
          status: "OVERDUE",
        },
        {
          id: "chg-2027-03",
          description: "Aluguel + Encargos",
          type: "RENT",
          reference_month: "2027-03",
          total_amount: 3680,
          due_date: "2027-03-10T00:00:00Z",
          status: "PENDING",
        },
      ],
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/locacao/dca018d9-0000-4000-8000-000000000001"]}>
          <Routes>
            <Route path="/locacao/:id" element={<RentalDetails />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const chargesHeading = await screen.findByText("Cobranças");
    const chargesCard = chargesHeading.closest(".bg-card") as HTMLElement;
    expect(chargesCard).not.toBeNull();

    // Atrasada -> Em aberto (cronológico) -> Pagas
    const initialDates = (
      await within(chargesCard).findAllByText(/Vence: \d{2}\/\d{2}\/\d{4}/)
    ).map((el) => el.textContent);
    expect(initialDates).toEqual([
      "Vence: 10/02/2027",
      "Vence: 10/03/2027",
      "Vence: 10/01/2029",
      "Vence: 10/01/2027",
    ]);

    // Filtros interativos
    fireEvent.click(within(chargesCard).getByRole("button", { name: "Pagas (1)" }));
    expect(
      within(chargesCard)
        .getAllByText(/Vence: \d{2}\/\d{2}\/\d{4}/)
        .map((el) => el.textContent),
    ).toEqual(["Vence: 10/01/2027"]);

    fireEvent.click(within(chargesCard).getByRole("button", { name: "Em aberto (3)" }));
    expect(
      within(chargesCard)
        .getAllByText(/Vence: \d{2}\/\d{2}\/\d{4}/)
        .map((el) => el.textContent),
    ).toEqual(["Vence: 10/02/2027", "Vence: 10/03/2027", "Vence: 10/01/2029"]);

    // Régua de Lembretes precisa quebrar linha no mobile para não vazar '+ Nova Regra'
    const novaRegraBtn = screen.getByRole("button", { name: /Nova Regra/i });
    expect(novaRegraBtn.parentElement).toHaveClass("flex-wrap");
    expect(novaRegraBtn.parentElement?.parentElement).toHaveClass("flex-wrap");

    // Painel de vistorias deve permanecer dentro do contêiner com padding/largura alinhada
    const inspectionsPanel = screen.getByTestId("rental-inspections-panel");
    expect(inspectionsPanel.closest(".max-w-6xl")).not.toBeNull();
  });
});
