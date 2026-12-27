import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { EsteiraDealModal } from "./EsteiraDealModal";
import type { Property } from "../../../shared/data";

const mocks = vi.hoisted(() => ({
  createDeal: vi.fn(),
  updateDeal: vi.fn(),
  updateDealStatus: vi.fn(),
  properties: [] as Property[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

vi.mock("../../../shared/components/PropertyModal", () => ({
  PropertyModal: () => null,
}));

vi.mock("../../../shared/context/CurrentUserContext", () => ({
  useCurrentUser: () => ({ userId: "user-1" }),
}));

vi.mock("../../../shared/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "user-1", current_company_id: "tenant-1" } }),
}));

vi.mock("../../../shared/context/PropertiesContext", () => ({
  usePropertiesContext: () => ({
    properties: mocks.properties,
    addProperty: vi.fn(),
    updateProperty: vi.fn(),
  }),
}));

vi.mock("../../../shared/context/LeadsContext", () => ({
  useLeadsContext: () => ({ leads: [] }),
}));

vi.mock("../../../shared/context/AgentsContext", () => ({
  useAgentsContext: () => ({ agents: [] }),
}));

vi.mock("../../../shared/context/DealsContext", () => ({
  useDealsContext: () => ({
    deals: [],
    dealDTOs: [],
    dealsLoading: false,
    dealsError: null,
    refreshDeals: vi.fn(),
    createDeal: mocks.createDeal,
    updateDeal: mocks.updateDeal,
    updateDealStatus: mocks.updateDealStatus,
  }),
}));

vi.mock("../../../shared/hooks/useRequestScopeGuard", () => ({
  useRequestScopeGuard: () => () => () => true,
}));

vi.mock("../../../shared/services/partnership.service", () => ({
  partnershipService: { getById: vi.fn().mockResolvedValue(null) },
}));

vi.mock("../../../shared/services/commissionRules.service", () => ({
  commissionRulesService: { get: vi.fn().mockResolvedValue([]) },
}));

beforeAll(() => {
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  mocks.createDeal.mockReset();
  mocks.updateDeal.mockReset();
  mocks.updateDealStatus.mockReset();
  mocks.properties = [
    {
      id: "prop-rent",
      title: "Casa Santa Cruz",
      address: {
        street: "Rua Santa Cruz",
        number: "921",
        neighborhood: "Vila Mariana",
        city: "São Paulo",
        state: "SP",
        stateCode: "SP",
        postalCode: "04121-002",
        country: "Brasil",
        countryCode: "BR",
      },
      price: 9000,
      salePrice: 0,
      rentPrice: 9000,
      type: "Casa",
      status: "Anunciado",
      beds: 3,
      baths: 2,
      area: 180,
      image: "",
      availableFor: ["rent"],
      listingType: "rent",
    },
    {
      id: "prop-both",
      title: "Apartamento Jardins",
      address: {
        street: "Alameda Lorena",
        number: "500",
        neighborhood: "Jardins",
        city: "São Paulo",
        state: "SP",
        stateCode: "SP",
        postalCode: "01424-000",
        country: "Brasil",
        countryCode: "BR",
      },
      price: 1450000,
      salePrice: 1450000,
      rentPrice: 6500,
      type: "Apartamento",
      status: "Anunciado",
      beds: 3,
      baths: 2,
      area: 120,
      image: "",
      availableFor: ["sale", "rent"],
      listingType: "sale",
    },
  ];
});

afterEach(() => {
  cleanup();
});

function renderModal(props: Partial<Parameters<typeof EsteiraDealModal>[0]> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <EsteiraDealModal open onClose={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
}

describe("EsteiraDealModal — pricing sync for sale, rent and dual-purpose properties", () => {
  it("auto-selects Locação and prefills rentPrice for a rent-only property", async () => {
    renderModal({ initialPropertyId: "prop-rent" });

    await waitFor(() => {
      const valueInput = document.querySelector<HTMLInputElement>('input[name="value"]');
      expect(valueInput?.value).toMatch(/9\.000/);
    });
    expect(screen.getByText(/Valor mensal do aluguel/i)).toBeInTheDocument();
  });

  it("prefills salePrice and switches to rentPrice when toggling type on a dual-purpose property", async () => {
    renderModal({ initialPropertyId: "prop-both" });

    await waitFor(() => {
      const valueInput = document.querySelector<HTMLInputElement>('input[name="value"]');
      expect(valueInput?.value).toMatch(/1\.450\.000/);
    });

    const trigger = screen.getAllByRole("combobox")[0];
    fireEvent.click(trigger);
    const rentOption = await screen.findByRole("option", { name: /Locação/i });
    fireEvent.click(rentOption);

    await waitFor(() => {
      const valueInput = document.querySelector<HTMLInputElement>('input[name="value"]');
      expect(valueInput?.value).toMatch(/6\.500/);
    });
  });

  it("persists deal value changes through updateDeal when editing a deal", async () => {
    mocks.updateDeal.mockResolvedValue({ id: "deal-1", value: 9200 });
    renderModal({
      dealToEdit: {
        id: "deal-1",
        client: "João Silva",
        clientId: "lead-1",
        property: "Casa Santa Cruz",
        propertyId: "prop-rent",
        type: "Locação",
        value: 9000,
        stage: "Em Negociação",
        date: "2026-12-01",
        avatarUrl: "",
      },
    });

    const valueInput = document.querySelector<HTMLInputElement>('input[name="value"]');
    expect(valueInput).not.toBeNull();
    fireEvent.change(valueInput!, { target: { value: "9200" } });

    fireEvent.click(screen.getByRole("button", { name: /Salvar Alterações/i }));

    await waitFor(() => {
      expect(mocks.updateDeal).toHaveBeenCalledWith("deal-1", {
        value: 9200,
        type: "RENT",
      });
    });
    expect(mocks.updateDealStatus).not.toHaveBeenCalled();
  });

  it("does not leak stale sale value after closing and reopening without a property or for a rental property", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onClose = vi.fn();
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <EsteiraDealModal open onClose={onClose} initialPropertyId="prop-both" />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      const valueInput = document.querySelector<HTMLInputElement>('input[name="value"]');
      expect(valueInput?.value).toMatch(/1\.450\.000/);
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <EsteiraDealModal open={false} onClose={onClose} initialPropertyId="prop-both" />
      </QueryClientProvider>,
    );

    rerender(
      <QueryClientProvider client={queryClient}>
        <EsteiraDealModal open onClose={onClose} initialPropertyId="prop-rent" />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      const valueInput = document.querySelector<HTMLInputElement>('input[name="value"]');
      expect(valueInput?.value).toMatch(/9\.000/);
    });
    expect(screen.getByText(/Valor mensal do aluguel/i)).toBeInTheDocument();
  });

  it("preserves Locação chosen before selecting a dual-purpose property and prefills rentPrice", async () => {
    renderModal();

    const trigger = screen.getAllByRole("combobox")[0];
    fireEvent.click(trigger);
    const rentOption = await screen.findByRole("option", { name: /Locação/i });
    fireEvent.click(rentOption);

    fireEvent.click(screen.getByText("Selecione um imóvel"));
    fireEvent.click(await screen.findByText(/Apartamento Jardins/i));

    await waitFor(() => {
      const valueInput = document.querySelector<HTMLInputElement>('input[name="value"]');
      expect(valueInput?.value).toMatch(/6\.500/);
    });
    expect(screen.getByText(/Valor mensal do aluguel/i)).toBeInTheDocument();
  });
});
