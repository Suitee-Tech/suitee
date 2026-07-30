import type { PropsWithChildren } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PortalPropertySummary } from "../services/portal.service";
import { PortalBuscar } from "./PortalBuscar";

const mocks = vi.hoisted(() => ({
  searchProperties: vi.fn(),
  createAppointment: vi.fn(),
  toggleFavorite: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("../services/portal.service", () => ({
  portalService: {
    searchProperties: mocks.searchProperties,
  },
}));

vi.mock("../context/PortalDealsContext", () => ({
  usePortalDeals: () => ({
    deals: [{ id: "deal-a", status: "NEGOTIATION" }],
    activeDeal: { id: "deal-a", status: "NEGOTIATION" },
    activeDealId: "deal-a",
    isLoading: false,
    setActiveDealId: vi.fn(),
  }),
}));

vi.mock("../hooks/useDealMutations", () => ({
  useCreateDealAppointment: () => ({
    mutateAsync: mocks.createAppointment,
  }),
  useToggleDealFavorite: () => ({
    isPending: false,
    variables: undefined,
    mutateAsync: mocks.toggleFavorite,
  }),
}));

vi.mock("../hooks/useDealResources", () => ({
  usePortalDealFavorites: () => ({ data: [] }),
}));

vi.mock("../components/AppointmentPickerDialog", () => ({
  AppointmentPickerDialog: () => null,
}));

vi.mock("../components/DealSwitcher", () => ({
  DealSwitcher: () => null,
}));

vi.mock("../components/PropertyMediaCarousel", () => ({
  PropertyMediaCarousel: () => null,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: mocks.toastError,
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function property(id: string, title: string): PortalPropertySummary {
  return {
    id,
    title,
    address: "Rua Exemplo, 10",
    neighborhood: "Centro",
    city: "São Paulo",
    state: "SP",
    price: 1_000_000,
    listing_type: "rent",
  };
}

describe("PortalBuscar request state", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    mocks.searchProperties.mockReset();
    mocks.createAppointment.mockReset();
    mocks.toggleFavorite.mockReset();
    mocks.toastError.mockReset();
  });

  function wrapper({ children }: PropsWithChildren) {
    return (
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </MemoryRouter>
    );
  }

  it("keeps the latest search visible when an older response finishes later", async () => {
    const initialRequest = deferred<PortalPropertySummary[]>();
    const latestRequest = deferred<PortalPropertySummary[]>();
    mocks.searchProperties.mockImplementation(
      (_dealId: string, params: { q?: string }) =>
        params.q === "novo" ? latestRequest.promise : initialRequest.promise,
    );

    render(<PortalBuscar />, { wrapper });

    expect(screen.queryByText("Nenhum imóvel")).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Buscar por bairro, cidade..."), {
      target: { value: "novo" },
    });

    await waitFor(() => expect(mocks.searchProperties).toHaveBeenCalledTimes(2));
    await act(async () => {
      latestRequest.resolve([property("property-new", "Imóvel Novo")]);
      await latestRequest.promise;
    });

    expect(await screen.findByText("Imóvel Novo")).toBeInTheDocument();

    await act(async () => {
      initialRequest.resolve([property("property-old", "Imóvel Antigo")]);
      await initialRequest.promise;
    });

    expect(screen.getByText("Imóvel Novo")).toBeInTheDocument();
    expect(screen.queryByText("Imóvel Antigo")).not.toBeInTheDocument();
  });
});
