import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PortalImovelDetail } from "./PortalImovelDetail";

// Regressão do "Imóvel não encontrado." no portal (2026-09-19).
//
// A página resolvia o imóvel APENAS pelo overview do lead (recomendação/match).
// Quem chega pela Busca — que lista imóveis por busca do negócio e entrega o
// objeto no `state` da navegação — via a mensagem de não encontrado mesmo com o
// imóvel existindo; recarregar a página (perdendo o `state`) tinha o mesmo
// efeito. Agora a resolução tem três caminhos: estado da navegação, busca do
// negócio ativo e, por último, o overview.
const mocks = vi.hoisted(() => ({
  getOverview: vi.fn(),
  searchProperties: vi.fn(),
  requestLeadVisit: vi.fn(),
  openDirectChannel: vi.fn(),
  activeDeal: { id: "deal-1" } as { id: string } | null,
}));

vi.mock("../services/portal.service", () => ({ portalService: mocks }));
vi.mock("../context/PortalDealsContext", () => ({
  usePortalDeals: () => ({ activeDeal: mocks.activeDeal, deals: [], activeDealId: mocks.activeDeal?.id ?? null }),
}));
vi.mock("../hooks/usePortalOverview", () => ({
  usePortalOverview: () => ({ data: mocks.getOverview(), isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("../hooks/usePortalWebSocket", () => ({ usePortalWebSocket: () => ({ onMessage: vi.fn(() => () => {}) }) }));
vi.mock("../../../shared/hooks/useDataChangeRefresh", () => ({ useDataChangeRefresh: vi.fn() }));

const imovel = {
  id: "property-1",
  title: "Apartamento no Centro",
  neighborhood: "Centro",
  city: "Curitiba",
  state: "PR",
  sale_price: 450000,
  rent_price: 2500,
  media_images: ["https://files.example/foto.jpg"],
  thumbnail_url: "https://files.example/foto.jpg",
};

function page(state?: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[{ pathname: "/portal/imoveis/property-1", state }]}
      >
        <Routes>
          <Route path="/portal/imoveis/:id" element={<PortalImovelDetail />} />
          <Route path="/portal/buscar" element={<div>Busca do portal</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOverview.mockReturnValue([]);
  mocks.searchProperties.mockResolvedValue([]);
  mocks.activeDeal = { id: "deal-1" };
});

describe("detalhe do imóvel no portal", () => {
  it("mostra o imóvel que veio no estado da navegação (Busca, Meus Imóveis, Dashboard)", async () => {
    render(page({ property: imovel, leadId: "lead-1", dealId: "deal-1" }));
    expect(await screen.findByText(imovel.title)).toBeInTheDocument();
    expect(screen.queryByText("Imóvel não encontrado.")).not.toBeInTheDocument();
  });

  it("recupera o imóvel pela busca do negócio quando a página é recarregada (sem estado)", async () => {
    mocks.searchProperties.mockResolvedValue([{ ...imovel }]);
    render(page());
    expect(await screen.findByText(imovel.title)).toBeInTheDocument();
    expect(mocks.searchProperties).toHaveBeenCalledWith("deal-1", {});
  });

  it("usa o overview quando o imóvel é a recomendação do lead e não há negócio ativo", async () => {
    mocks.activeDeal = null;
    mocks.getOverview.mockReturnValue([
      { id: "lead-1", recommended_property_id: imovel.id, recommended_property: imovel, matched_properties: [] },
    ]);
    render(page());
    expect(await screen.findByText(imovel.title)).toBeInTheDocument();
  });

  it("não afirma 'não encontrado' quando o imóvel realmente não está em nenhuma fonte, e oferece a busca", async () => {
    mocks.activeDeal = null;
    render(page());
    expect(await screen.findByText("Imóvel não encontrado.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver imóveis disponíveis" })).toBeInTheDocument();
  });
});
