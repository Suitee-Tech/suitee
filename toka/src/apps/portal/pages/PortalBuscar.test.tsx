import type { PropsWithChildren } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PortalPropertySummary } from "../services/portal.service";
import { PortalBuscar } from "./PortalBuscar";

const mocks = vi.hoisted(() => ({
  deal: { id: "deal-a", status: "NEGOTIATION" } as any,
  getOverview: vi.fn(),
  requestLeadVisit: vi.fn(),
  searchProperties: vi.fn(),
  createAppointment: vi.fn(),
  toggleFavorite: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("../services/portal.service", () => ({
  portalService: {
    searchProperties: mocks.searchProperties,
    getOverview: mocks.getOverview,
    requestLeadVisit: mocks.requestLeadVisit,
  },
}));

vi.mock("../context/PortalDealsContext", () => ({
  usePortalDeals: () => ({
    deals: mocks.deal ? [mocks.deal] : [],
    activeDeal: mocks.deal,
    activeDealId: mocks.deal?.id,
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
  AppointmentPickerDialog: ({ open, onSubmit }: any) => open ? <button onClick={() => void onSubmit({ date: new Date("2099-10-20T00:00:00"), startTime: "14:00", endTime: "15:30", note: " Acesso à garagem " })}>Enviar horário da visita</button> : null,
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
    mocks.deal = { id: "deal-a", status: "NEGOTIATION" };
    mocks.getOverview.mockReset();
    mocks.requestLeadVisit.mockReset().mockResolvedValue({});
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
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar imóveis" }), {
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
  it("sends the selected property, duration and note for a deal visit", async () => {
    mocks.searchProperties.mockResolvedValue([property("selected", "Imóvel escolhido")]);
    mocks.createAppointment.mockResolvedValue({});
    render(<PortalBuscar />, { wrapper });
    await screen.findByText("Imóvel escolhido");
    fireEvent.click(screen.getByRole("button", { name: "Agendar" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar horário da visita" }));
    await waitFor(() => expect(mocks.createAppointment).toHaveBeenCalledWith(expect.objectContaining({ property_id: "selected", time: "14:00", end_time: "15:30", description: expect.stringContaining("Acesso à garagem") })));
  });
  it("sends duration and note for a lead visit without a deal", async () => {
    mocks.deal = null;
    mocks.getOverview.mockResolvedValue([{ id: "lead", name: "Lucas", has_preferences: false, recommended_property_id: "selected", recommended_property: { id: "selected", title: "Imóvel escolhido" }, matched_properties: [] }]);
    render(<PortalBuscar />, { wrapper });
    await screen.findByText("Imóvel escolhido");
    fireEvent.click(screen.getByRole("button", { name: "Agendar" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar horário da visita" }));
    await waitFor(() => expect(mocks.requestLeadVisit).toHaveBeenCalledWith("lead", { property_id: "selected", date: "2099-10-20", time: "14:00", end_time: "15:30", note: "Acesso à garagem" }));
  });

});
