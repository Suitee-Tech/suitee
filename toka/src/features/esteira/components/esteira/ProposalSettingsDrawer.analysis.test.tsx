import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionsContext } from "../../../../shared/context/PermissionsContext";
import { allDealsQueryKey, dealQueryKey } from "../../../../shared/deals/queries";
import { dealService, type DealDTO } from "../../../../shared/services/deal.service";
import { ProposalSettingsDrawer } from "./ProposalSettingsDrawer";

vi.mock("../../../../shared/context/DealsContext", () => ({
  useDealsContext: () => ({
    updateParty: vi.fn(),
    updateSigner: vi.fn(),
  }),
}));

vi.mock("../../../../shared/services/deal.service", () => ({
  dealService: {
    updateAnalysisOverrides: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function makeDeal(type: "SALE" | "RENT"): DealDTO {
  return {
    id: `deal-${type}`,
    tenant_id: "tenant-1",
    type,
    status: "ANALYSIS",
    property_id: "prop-1",
    owner_id: "owner-1",
    customer_id: "cust-1",
    broker_id: "broker-1",
    value: 500000,
    commission: 25000,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    parties: [
      {
        id: "owner-1",
        name: "Titular Exemplo",
        email: "titular@example.com",
        role: "owner",
        is_primary: true,
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
      },
      {
        id: "owner-spouse",
        name: "Conjuge Exemplo",
        email: "conjuge@example.com",
        role: "spouse",
        spouse_of_party_id: "owner-1",
        is_primary: false,
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
      },
    ],
    signers: [],
  };
}

function renderDrawer(deal: DealDTO, granted: string[], qc = new QueryClient()) {
  return render(
    <QueryClientProvider client={qc}>
      <PermissionsContext.Provider
        value={{
          can: (perm: string) => granted.includes(perm),
          isLoading: false,
          role: "custom",
          permissions: granted,
          hasRole: () => false,
          refresh: async () => {},
        } as never}
      >
        <MemoryRouter>
          <ProposalSettingsDrawer open onClose={() => {}} deal={deal} />
        </MemoryRouter>
      </PermissionsContext.Provider>
    </QueryClientProvider>,
  );
}

describe("ProposalSettingsDrawer — permissões isoladas por contexto", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("bloqueia edição para corretor sem permissão e oculta link de Configurações", () => {
    renderDrawer(makeDeal("SALE"), ["deals:write"]);
    expect(screen.getByText(/Critérios da Análise \(Compra e Venda\)/)).toBeInTheDocument();
    expect(screen.getByText(/somente leitura para o seu perfil/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Padrão em Configurações/i })).not.toBeInTheDocument();
    const scoreBtn = screen.getAllByRole("button", { name: /Score:/i })[0];
    expect(scoreBtn).toBeDisabled();
  });

  it("permite edição apenas no contexto autorizado e exibe atalho para a aba correta", () => {
    const { unmount } = renderDrawer(makeDeal("RENT"), ["settings:manage_rent_analysis"]);
    expect(screen.getByText(/Critérios da Análise \(Locação\)/)).toBeInTheDocument();
    const rentLink = screen.getByRole("link", { name: /Padrão em Configurações/i });
    expect(rentLink).toHaveAttribute("href", "/configuracoes?tab=analysis_rent");
    expect(screen.getAllByRole("button", { name: /Score:/i })[0]).not.toBeDisabled();
    unmount();

    // Gestor só de Locação NÃO edita pasta de Compra e Venda
    renderDrawer(makeDeal("SALE"), ["settings:manage_rent_analysis"]);
    expect(screen.getByText(/somente leitura para o seu perfil/i)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Score:/i })[0]).toBeDisabled();
  });

  it("deals:approve permite override na pasta mesmo sem acesso às Configurações padrão", () => {
    renderDrawer(makeDeal("SALE"), ["deals:approve"]);
    expect(screen.getAllByRole("button", { name: /Score:/i })[0]).not.toBeDisabled();
    expect(screen.queryByRole("link", { name: /Padrão em Configurações/i })).not.toBeInTheDocument();
  });

  it("atualiza dealQueryKey e lista ao salvar override e descarta overrides órfãos", async () => {
    const deal: DealDTO = {
      ...makeDeal("SALE"),
      analysis_overrides: {
        "removed-party": { cnd: "optional" },
      },
    };
    const updatedDeal: DealDTO = {
      ...deal,
      updated_at: "2026-12-20T01:00:00Z",
      analysis_overrides: {
        "owner-1": { score: "required" },
      },
    };
    const qc = new QueryClient();
    qc.setQueryData(dealQueryKey(deal.id, deal.tenant_id), deal);
    qc.setQueryData(allDealsQueryKey(deal.tenant_id), [deal]);
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    vi.mocked(dealService.updateAnalysisOverrides).mockResolvedValue({
      data: { data: updatedDeal },
    } as never);

    renderDrawer(deal, ["deals:approve"], qc);
    fireEvent.click(screen.getAllByRole("button", { name: /Score:/i })[0]);

    await waitFor(() => {
      expect(dealService.updateAnalysisOverrides).toHaveBeenCalledWith(deal.id, {
        "owner-1": { score: "required" },
      });
    });
    await waitFor(() => {
      expect(qc.getQueryData<DealDTO>(dealQueryKey(deal.id, deal.tenant_id))?.analysis_overrides).toEqual({
        "owner-1": { score: "required" },
      });
    });
    expect(qc.getQueryData<DealDTO[]>(allDealsQueryKey(deal.tenant_id))?.[0]?.analysis_overrides).toEqual({
      "owner-1": { score: "required" },
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: dealQueryKey(deal.id, deal.tenant_id),
      exact: true,
    });
  });
});
