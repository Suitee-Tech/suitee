import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { EsteiraDealDetails } from "./EsteiraDealDetails";
import { LAYER } from "../../../shared/ui/layers";

const mocks = vi.hoisted(() => ({
  getById: vi.fn(),
  getContractsByDeal: vi.fn(),
  addAppointment: vi.fn(),
  updateAppointment: vi.fn(),
  deleteAppointment: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  canReadContracts: true,
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock("../../../shared/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "user-1", current_company_id: "tenant-1" } }),
  useOptionalAuth: () => ({ user: { id: "user-1", current_company_id: "tenant-1" } }),
}));

vi.mock("../../../shared/context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: (perm: string) => perm !== "contracts:read" || mocks.canReadContracts,
    isLoading: false,
  }),
}));

vi.mock("../../../shared/context/DealChecklistsContext", () => ({
  useDealChecklistsContext: () => ({
    dealChecklists: {},
    updateChecklistFromDeal: vi.fn(),
  }),
}));

vi.mock("../../../shared/context/PropertiesContext", () => ({
  usePropertiesContext: () => ({
    properties: [
      { id: "prop-1", title: "Casa Santa Cruz", displayId: "IMV-01", address: { street: "Rua Santa Cruz", number: "921" } },
    ],
  }),
}));

vi.mock("../../../shared/context/LeadsContext", () => ({
  useLeadsContext: () => ({
    leads: [
      { id: "lead-1", name: "Snoop Biggle", email: "snoop@example.com", phone: "11999999999" },
    ],
  }),
}));

vi.mock("../../../shared/context/CalendarContext", () => ({
  useCalendarContext: () => ({
    addAppointment: mocks.addAppointment,
    updateAppointment: mocks.updateAppointment,
    deleteAppointment: mocks.deleteAppointment,
    currentUserId: "user-1",
  }),
}));

vi.mock("../../../shared/context/AgentsContext", () => ({
  useAgentsContext: () => ({
    agents: [
      { id: "user-1", name: "Usuário Logado" },
      { id: "broker-1", name: "Carlos Corretor" },
    ],
  }),
}));

vi.mock("../../../shared/services/deal.service", () => ({
  dealService: {
    getById: mocks.getById,
  },
}));

vi.mock("../../../shared/services/contract.service", () => ({
  contractService: {
    getByDealId: mocks.getContractsByDeal,
  },
}));

vi.mock("./esteira/ProposalTab", () => ({ ProposalTab: () => <div>Propostas</div> }));
vi.mock("./esteira/DocumentationTab", () => ({ DocumentationTab: () => <div>Docs</div> }));
vi.mock("./esteira/AnalysisTab", () => ({ AnalysisTab: () => <div>Análise</div> }));
vi.mock("./esteira/ContractTab", () => ({ ContractTab: () => <div>Assinatura</div> }));
vi.mock("./esteira/FinanceiroTab", () => ({ FinanceiroTab: () => <div>Financeiro</div> }));
vi.mock("./esteira/ProposalSettingsDrawer", () => ({ ProposalSettingsDrawer: () => null }));
vi.mock("./PartiesPanel", () => ({ PartiesPanel: () => <div>Partes</div> }));
vi.mock("../../../shared/components/lancamentos/CounterpartyLancamentosLink", () => ({
  CounterpartyLancamentosLink: () => null,
}));

beforeAll(() => {
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  mocks.getById.mockReset();
  mocks.getContractsByDeal.mockReset();
  mocks.canReadContracts = true;
  mocks.addAppointment.mockReset();
  mocks.updateAppointment.mockReset();
  mocks.deleteAppointment.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();

  mocks.getById.mockResolvedValue({
    data: {
      data: {
        id: "deal-1",
        type: "RENT",
        status: "NEGOTIATION",
        property_id: "prop-1",
        owner_id: "owner-1",
        customer_id: "lead-1",
        lead_id: "lead-1",
        broker_id: "broker-1",
        value: 9000,
        commission: 0,
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
        tenant_id: "tenant-1",
        parties: [
          {
            id: "party-1",
            lead_id: "lead-1",
            name: "Snoop Biggle",
            email: "snoop@example.com",
            role: "tenant",
            is_primary: true,
            created_at: "2026-12-01T10:00:00Z",
            updated_at: "2026-12-01T10:00:00Z",
          },
        ],
        signers: [],
      },
    },
  });
  mocks.getContractsByDeal.mockResolvedValue({ data: { data: [] } });
});

afterEach(() => {
  cleanup();
});

function renderDetails() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <EsteiraDealDetails
          contract={{
            id: "deal-1",
            client: "Snoop Biggle",
            clientId: "lead-1",
            property: "Casa Santa Cruz",
            propertyId: "prop-1",
            brokerId: "broker-1",
            type: "Locação",
            value: 9000,
            stage: "Em Negociação",
            date: "2026-12-01",
            avatarUrl: "",
          }}
          onClose={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("EsteiraDealDetails — Agendar visita no painel lateral", () => {
  it("opens LeadAppointmentPanel above EsteiraDealDetails with deal info pre-filled and submits", async () => {
    mocks.addAppointment.mockResolvedValue({
      id: "appt-1",
      title: "Visita — Snoop Biggle",
      client: "Snoop Biggle",
      type: "Visita",
      date: "2099-05-10",
      time: "14:00",
      endTime: "15:00",
      status: "Pendente",
      priority: "Media",
      leadId: "lead-1",
      propertyId: "prop-1",
      contractId: "deal-1",
      agentId: "broker-1",
    });

    renderDetails();

    const trigger = await screen.findByRole("button", { name: /Agendar visita/i });
    fireEvent.click(trigger);

    const panelHeading = await screen.findByRole("heading", { name: "Agendar visita", level: 3 });
    const panelContainer = panelHeading.closest('[role="dialog"]') as HTMLElement | null;
    expect(panelContainer).not.toBeNull();
    expect(Number(panelContainer?.style.zIndex)).toBeGreaterThanOrEqual(LAYER.panelAction);
    expect(Number(panelContainer?.style.zIndex)).toBeGreaterThan(LAYER.panel);

    const panelScope = within(panelContainer as HTMLElement);
    expect(panelScope.getByText("Casa Santa Cruz • Snoop Biggle")).toBeInTheDocument();
    expect(panelScope.getByLabelText("Título *")).toHaveValue("Visita — Snoop Biggle");
    expect(panelScope.getByText("Casa Santa Cruz (ID: IMV-01)")).toBeInTheDocument();
    expect(panelScope.getByText("Carlos Corretor")).toBeInTheDocument();
    expect(panelScope.getByText(/Casa Santa Cruz · Locação · Snoop Biggle/)).toBeInTheDocument();
    expect(panelScope.queryByText("deal-1")).not.toBeInTheDocument();

    fireEvent.click(panelScope.getByLabelText("Data *"));
    fireEvent.change(screen.getByLabelText("Digitar data manualmente"), { target: { value: "2099-05-10" } });
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.change(panelScope.getByLabelText("Início *"), { target: { value: "14:00" } });
    expect(screen.getByLabelText("Fim")).toHaveValue("15:00");
    fireEvent.change(screen.getByLabelText("Local"), { target: { value: "Portaria" } });

    fireEvent.click(screen.getByRole("button", { name: "Agendar" }));

    await waitFor(() => expect(mocks.addAppointment).toHaveBeenCalledTimes(1));
    expect(mocks.addAppointment.mock.calls[0][0]).toMatchObject({
      title: "Visita — Snoop Biggle",
      client: "Snoop Biggle",
      leadId: "lead-1",
      propertyId: "prop-1",
      contractId: "deal-1",
      agentId: "broker-1",
      type: "Visita",
      date: "2099-05-10",
      time: "14:00",
      endTime: "15:00",
      location: "Portaria",
    });

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Agendar visita", level: 3 })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Agendar visita/i })).toBeInTheDocument();
  });

  it("validates end time after start time using EventForm rules before submitting", async () => {
    renderDetails();

    fireEvent.click(await screen.findByRole("button", { name: /Agendar visita/i }));
    await screen.findByRole("heading", { name: "Agendar visita", level: 3 });

    fireEvent.click(screen.getByRole("button", { name: "Amanhã" }));
    fireEvent.change(screen.getByLabelText("Início *"), { target: { value: "15:00" } });
    const endInput = screen.getByLabelText("Fim");
    fireEvent.change(endInput, { target: { value: "14:00" } });
    fireEvent.blur(endInput);

    expect(screen.getByText("O fim precisa ser depois do início")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Agendar" }));
    expect(mocks.addAppointment).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Campos obrigatórios: O fim precisa ser depois do início",
    );
  });

  it("does not fetch deal contracts when caller lacks contracts:read permission", async () => {
    mocks.canReadContracts = false;
    renderDetails();

    await screen.findByRole("button", { name: /Agendar visita/i });
    expect(mocks.getContractsByDeal).not.toHaveBeenCalled();
  });
});
