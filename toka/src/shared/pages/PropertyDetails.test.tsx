import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Property } from "../data";
import { PropertyDetails } from "./PropertyDetails";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  getHistory: vi.fn(),
  getMaintenances: vi.fn(),
  getInspections: vi.fn(),
  getContracts: vi.fn(),
  listRentals: vi.fn(),
  listDeals: vi.fn(),
  listCommissionsByProperty: vi.fn(),
  getDocsByEntity: vi.fn(),
  searchParams: "tab=contracts",
}));

const sampleProperty: Property = {
  id: "3a3db80d-7262-443d-96c8-67bcbede912f",
  title: "Cobertura Jardim Paulista",
  description: "Imóvel amplo e iluminado",
  address: {
    street: "Alameda Santos",
    number: "1200",
    neighborhood: "Jardim Paulista",
    city: "São Paulo",
    state: "São Paulo",
    stateCode: "SP",
    postalCode: "01418-100",
    country: "Brasil",
    countryCode: "BR",
  },
  price: 1200000,
  salePrice: 1200000,
  saleOriginalPrice: 1100000,
  rentPrice: 6500,
  rentOriginalPrice: 7000,
  condominiumFee: 1800,
  propertyTax: 4200,
  type: "Apartamento",
  status: "Disponível",
  beds: 3,
  baths: 3,
  suites: 2,
  parkingSpaces: 2,
  area: 185,
  image: "",
  images: [],
  ownerId: "lead-owner-current",
  owners: [{ id: "lead-owner-current", percentage: 100 }],
  capturingBrokers: [{ id: "broker-cap", role: "captador", commissionPct: 30 }],
  availableFor: ["sale", "rent"],
  listingType: "sale",
};

vi.mock("react-router", () => ({
  useNavigate: () => mocks.navigate,
  useParams: () => ({ id: sampleProperty.id }),
  useSearchParams: () => [new URLSearchParams(mocks.searchParams), vi.fn()],
}));

vi.mock("../context/PropertiesContext", () => ({
  usePropertiesContext: () => ({
    properties: [sampleProperty],
    updateProperty: vi.fn(),
    updatePropertyStatus: vi.fn(),
  }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", current_company_id: "tenant-1" } }),
}));

vi.mock("../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: () => true,
    profile: "admin",
    isLoading: false,
  }),
}));

vi.mock("../context/LeadsContext", () => ({
  useLeadsContext: () => ({
    leads: [
      { id: "lead-owner-current", name: "Beatriz Proprietária" },
      { id: "lead-buyer", name: "Eduardo Comprador" },
    ],
  }),
}));

vi.mock("../context/AgentsContext", () => ({
  useAgentsContext: () => ({
    agents: [
      { id: "broker-close", name: "Rafael Fechamento", role: "corretor" },
      { id: "broker-cap", name: "Camila Captadora", role: "corretor" },
    ],
  }),
}));

vi.mock("../services/property.service", () => ({
  propertyService: {
    getById: vi.fn(),
    getHistory: mocks.getHistory,
  },
}));

vi.mock("../services/maintenance.service", () => ({
  maintenanceService: { getAll: mocks.getMaintenances },
}));

vi.mock("../services/inspection.service", () => ({
  inspectionService: { getAll: mocks.getInspections },
}));

vi.mock("../services/contract.service", () => ({
  contractService: { getAll: mocks.getContracts },
}));

vi.mock("../services/rental.service", () => ({
  rentalService: { list: mocks.listRentals },
}));

vi.mock("../services/deal.service", () => ({
  dealService: { list: mocks.listDeals },
}));

vi.mock("../services/commission.service", () => ({
  commissionService: { listByProperty: mocks.listCommissionsByProperty },
}));

vi.mock("../services/document.service", () => ({
  documentService: { getByEntity: mocks.getDocsByEntity },
}));

vi.mock("../services/site.service", () => ({
  siteService: { resync: vi.fn() },
}));

vi.mock("../components/PropertyCommissionCard", () => ({
  PropertyCommissionCard: () => <div>ComissãoMock</div>,
}));

vi.mock("../components/PropertyWebPerformanceCard", () => ({
  PropertySiteLink: () => null,
  PropertyWebPerformanceCard: () => null,
}));

vi.mock("../components/documents/EntityDocumentsSection", () => ({
  EntityDocumentsSection: () => <div>DocsMock</div>,
}));

vi.mock("../components/PropertyModal", () => ({
  PropertyModal: () => null,
}));

describe("PropertyDetails integrated resource queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDocsByEntity.mockResolvedValue({ data: { data: [] } });
    mocks.getHistory.mockResolvedValue({
      property_id: sampleProperty.id,
      price_history: [
        {
          id: "ph-1",
          property_id: sampleProperty.id,
          price_kind: "sale",
          previous_amount: 1100000,
          new_amount: 1200000,
          delta_amount: 100000,
          delta_pct: 9.09,
          currency: "BRL",
          source: "update",
          recorded_at: "2026-04-01T10:00:00Z",
        },
      ],
      owner_history: [
        {
          id: "oh-1",
          property_id: sampleProperty.id,
          lead_id: "lead-owner-current",
          owner_name: "Beatriz Proprietária",
          owner_type: "person",
          percentage: 100,
          started_at: "2026-01-01T00:00:00Z",
          is_current: true,
          reason: "initial_capture",
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
    });
    mocks.getMaintenances.mockResolvedValue({
      data: [{ id: "m1", property_id: sampleProperty.id, status: "Concluído", category: "pintura", type: "preventiva", requester: "Beatriz", profile: "proprietario", priority: "media", contract_id: "", property_title: "", tenant_id: "tenant-1", created_at: "2026-02-01T00:00:00Z", updated_at: "2026-02-01T00:00:00Z" }],
      meta: { total: 1, limit: 100 },
    });
    mocks.getInspections.mockResolvedValue({ data: [], meta: { total: 0, limit: 100 } });
    mocks.getContracts.mockResolvedValue([
      {
        id: "ct-1",
        display_id: "CTR-SALE-01",
        type: "venda",
        status: "SIGNED",
        content: "",
        signatories: [],
        start_date: "2026-05-01T00:00:00Z",
        customer_id: "lead-buyer",
        value: 1200000,
      },
    ]);
    mocks.listRentals.mockResolvedValue({ data: { data: [], meta: { total: 0, limit: 100 } } });
    mocks.listDeals.mockResolvedValue({
      data: {
        data: [
          {
            id: "deal-1",
            display_id: "NEG-100",
            type: "SALE",
            status: "CONVERTED",
            property_id: sampleProperty.id,
            owner_id: "lead-owner-current",
            customer_id: "lead-buyer",
            broker_id: "broker-close",
            value: 1200000,
            commission: 60000,
            created_at: "2026-04-15T00:00:00Z",
            updated_at: "2026-05-01T00:00:00Z",
            tenant_id: "tenant-1",
          },
        ],
        meta: { total: 1, limit: 100 },
      },
    });
    mocks.listCommissionsByProperty.mockResolvedValue({ data: [], total: 0 });
  });

  it("queries property-scoped resources and renders deep-linked resource tabs", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <PropertyDetails />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("CTR-SALE-01")).toBeTruthy();
      expect(screen.getByText("NEG-100")).toBeTruthy();
    });

    expect(mocks.getHistory).toHaveBeenCalledWith(sampleProperty.id);
    expect(mocks.getMaintenances).toHaveBeenCalledWith({ property_id: sampleProperty.id, limit: 100, offset: 0 });
    expect(mocks.getInspections).toHaveBeenCalledWith({ property_id: sampleProperty.id, limit: 100, offset: 0 });
    expect(mocks.getContracts).toHaveBeenCalledWith({ property_id: sampleProperty.id });
    expect(mocks.listRentals).toHaveBeenCalledWith({ property_id: sampleProperty.id, limit: 100, offset: 0 });
    expect(mocks.listDeals).toHaveBeenCalledWith({ property_id: sampleProperty.id, limit: 100, offset: 0 });
    expect(mocks.listCommissionsByProperty).toHaveBeenCalledWith(sampleProperty.id, 100, 0);

    expect(screen.getByRole("tab", { name: /Contratos & Negócios \(2\)/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Manutenção & Vistorias \(1\)/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Financeiro & Preços/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Histórico & Envolvidos/i })).toBeTruthy();
  });

  it("exibe orientações de garantias locatícias na aba Detalhes & Características", async () => {
    mocks.searchParams = "tab=details";
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <PropertyDetails />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Garantias locatícias aceitas")).toBeTruthy();
    });
    expect(
      screen.getByText(/Herdando todas as modalidades habilitadas na imobiliária/i),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Editar garantias" })).toBeTruthy();
    mocks.searchParams = "tab=contracts";
  });
});
