import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsProvider } from "../context/AgentsContext";
import { LeadRoulette } from "./LeadRoulette";
import type { BrokerDTO } from "../services/broker.service";

beforeAll(() => {
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const mocks = vi.hoisted(() => ({
  getAllBrokers: vi.fn(),
  createBroker: vi.fn(),
  updateBroker: vi.fn(),
  listCompanyMembers: vi.fn(),
  setActiveRouletteAgents: vi.fn(),
}));

vi.mock("../services/broker.service", () => ({
  brokerService: {
    getAll: mocks.getAllBrokers,
    create: mocks.createBroker,
    update: mocks.updateBroker,
  },
}));

vi.mock("../services/lead.service", () => ({
  leadService: {
    getRouletteConfig: vi.fn().mockResolvedValue({ last_index: -1, stage_broker_pools: {}, qualFields: [] }),
    getRouletteHistory: vi.fn().mockResolvedValue({ items: [] }),
    getRouletteUnassignedStatus: vi.fn().mockResolvedValue({ has_unassigned: false, count: 0 }),
    updateRouletteConfig: vi.fn().mockResolvedValue({ enabled: false, active_brokers: [] }),
    simulateRoulette: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock("../context/LeadsContext", () => ({
  useLeadsContext: () => ({
    isRouletteEnabled: false,
    isRouletteMutationPending: false,
    setIsRouletteEnabled: vi.fn(),
    activeRouletteAgents: [],
    setActiveRouletteAgents: mocks.setActiveRouletteAgents,
    togglingAgents: new Set<string>(),
    leads: [],
  }),
}));

vi.mock("../context/PropertiesContext", () => ({
  usePropertiesContext: () => ({ properties: [] }),
}));

vi.mock("../context/FocusModeContext", () => ({
  useFocusMode: () => ({ focusMode: false }),
}));

vi.mock("../ws/useWsSubscription", () => ({
  useWsSubscription: () => {},
}));

vi.mock("../ws/useWsConnectionState", () => ({
  useWsConnectionState: () => false,
}));

vi.mock("../hooks/useRouletteConfig", () => ({
  useRouletteAudit: () => ({ data: { items: [] }, isLoading: false }),
  useRouletteConfig: () => ({ data: { warnings: [] } }),
  useRouletteConfigWatcher: () => {},
}));

vi.mock("../../lib/permissions/usePermission", () => ({
  useCan: () => (perm: string) =>
    [
      "leads:configure_roulette",
      "leads:view_roulette",
      "brokers:read",
      "brokers:write",
      "system:view_audit_trail",
    ].includes(perm),
}));

vi.mock("../lib/agentsCache", () => ({
  readAgentsCache: () => [],
  writeAgentsCache: () => {},
}));

vi.mock("../components/QualificationFormBuilder", () => ({
  DEFAULT_QUAL_FIELDS: [],
  extractCapabilityOptions: () => ({ specialties: [], regions: [] }),
  QualificationFormBuilder: () => null,
}));

vi.mock("../components/BrokerCapabilitiesPanel", () => ({
  BrokerCapabilitiesPanel: () => null,
}));

vi.mock("../components/SLARulesConfig", () => ({
  SLARulesConfig: () => null,
}));

describe("LeadRoulette broker sync and selection dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const store: BrokerDTO[] = [];

    mocks.getAllBrokers.mockImplementation(async () => ({ data: { data: [...store] } }));
    mocks.createBroker.mockImplementation(async (dto: any) => {
      const created: BrokerDTO = {
        id: dto.id,
        name: dto.name,
        role: dto.role,
        email: dto.email,
        avatar: dto.avatar || "",
        active: dto.active ?? true,
        tenant_id: "comp-cariri",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      store.push(created);
      return { data: { data: created } };
    });
    mocks.listCompanyMembers.mockResolvedValue([
      { account_id: "u-bruno", email: "bruno@cariri.com.br", name: "Bruno Cariri", profile: "owner", functional_role: "admin", is_active: true },
      { account_id: "u-yuri", email: "yuri@cariri.com.br", name: "Yuri Cariri", profile: "member", functional_role: "gestor", is_active: true },
      { account_id: "u-jaq", email: "jaqueline@cariri.com.br", name: "Jaqueline Carvalho", profile: "member", functional_role: "corretor", is_active: true },
      { account_id: "u-jul", email: "juliana@cariri.com.br", name: "Juliana Cabral", profile: "member", functional_role: "corretor", is_active: true },
      { account_id: "u-caua", email: "caua@cariri.com.br", name: "Cauã de Souza", profile: "member", functional_role: "corretor", is_active: true },
    ]);
  });

  it("sincroniza membros ausentes ao abrir /roleta e permite escolher corretores em Adicionar Corretor à Roleta", async () => {
    render(
      <MemoryRouter>
        <AgentsProvider
          isAuthenticated
          companyId="comp-cariri"
          permissionsLoading={false}
          canReadBrokers
          canWriteBrokers
          listCompanyMembers={mocks.listCompanyMembers}
          me={{ id: "u-bruno", name: "Bruno Cariri", role: "user" }}
        >
          <LeadRoulette />
        </AgentsProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(mocks.createBroker).toHaveBeenCalledTimes(5));

    fireEvent.click(screen.getByRole("tab", { name: /Corretores & Fila/i }));

    await waitFor(() => {
      expect(screen.getByText("Jaqueline Carvalho")).toBeInTheDocument();
      expect(screen.getByText("Juliana Cabral")).toBeInTheDocument();
      expect(screen.getByText("Cauã de Souza")).toBeInTheDocument();
      expect(screen.getByText("Yuri Cariri")).toBeInTheDocument();
      expect(screen.getByText("Bruno Cariri")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Adicionar Corretor à Roleta/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Jaqueline Carvalho")).toBeInTheDocument();
    expect(within(dialog).getByText("Juliana Cabral")).toBeInTheDocument();
    expect(within(dialog).getByText("Cauã de Souza")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByLabelText("Selecionar Jaqueline Carvalho"));
    fireEvent.click(within(dialog).getByLabelText("Selecionar Juliana Cabral"));
    fireEvent.click(within(dialog).getByRole("button", { name: /Adicionar à roleta \(2\)/i }));

    expect(mocks.setActiveRouletteAgents).toHaveBeenCalledTimes(1);
    const updater = mocks.setActiveRouletteAgents.mock.calls[0][0] as (prev: string[]) => string[];
    expect(updater([])).toEqual(["u-jaq", "u-jul"]);
  });
});
