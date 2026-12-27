import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaptacaoWizard } from "./CaptacaoWizard";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  captacaoCriar: vi.fn(),
  fetchProperties: vi.fn(),
  updateLeadStatus: vi.fn(),
  convertToClient: vi.fn(),
  getAllLeads: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  syncBrokers: vi.fn(),
  refreshBrokers: vi.fn(),
}));

vi.mock("react-router", () => ({
  useNavigate: () => mocks.navigate,
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
    info: vi.fn(),
  },
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "admin-no-broker", current_company_id: "tenant-1" } }),
}));

vi.mock("../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: () => true,
    isLoading: false,
  }),
}));

vi.mock("../context/AgentsContext", () => ({
  useAgentsContext: () => ({
    // Simula admin sem registro em crm.brokers (agents tem fallback `me`, registeredBrokers é vazio)
    agents: [{ id: "admin-no-broker", name: "Admin Sem Corretor", role: "admin" }],
    registeredBrokers: [],
    syncBrokers: mocks.syncBrokers,
    refreshBrokers: mocks.refreshBrokers,
  }),
}));

vi.mock("../context/LeadsContext", () => ({
  useLeadsContext: () => ({
    leads: [
      {
        id: "owner-1",
        name: "Carlos Proprietário",
        role: "owner",
        leadType: "captacao",
        status: "Novo",
      },
    ],
    updateLeadStatus: mocks.updateLeadStatus,
  }),
}));

vi.mock("../context/PropertiesContext", () => ({
  usePropertiesContext: () => ({
    properties: [],
    fetchProperties: mocks.fetchProperties,
  }),
}));

vi.mock("../services/captacao.service", () => ({
  captacaoService: {
    criar: mocks.captacaoCriar,
  },
}));

vi.mock("../services/lead.service", () => ({
  leadService: {
    getAll: mocks.getAllLeads,
    convertToClient: mocks.convertToClient,
  },
}));

vi.mock("../services/cep.service", () => ({
  lookupCep: vi.fn().mockResolvedValue(null),
}));

vi.mock("./DeferredMediaSection", () => ({
  DeferredMediaSection: () => <div>Mídia</div>,
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.captacaoCriar.mockReset();
  mocks.fetchProperties.mockReset().mockResolvedValue(undefined);
  mocks.updateLeadStatus.mockReset().mockResolvedValue(undefined);
  mocks.convertToClient.mockReset().mockResolvedValue(undefined);
  mocks.getAllLeads.mockReset().mockResolvedValue({ data: [] });
  mocks.toastError.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.syncBrokers.mockReset().mockResolvedValue(undefined);
  mocks.refreshBrokers.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function advanceToStep6(user: ReturnType<typeof userEvent.setup>) {
  // Step 1: Origem (novo)
  await user.click(screen.getByRole("button", { name: /Próximo/i }));

  // Step 2: Proprietário (já vem pré-selecionado via initialOwnerLeadId)
  await user.click(screen.getByRole("button", { name: /Próximo/i }));

  // Step 3: Imóvel (ExpandableSidePanel renderiza em portal)
  const titleInput = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('input[name="title"]');
    expect(el).not.toBeNull();
    return el!;
  });
  fireEvent.change(titleInput, { target: { value: "Apartamento Teste Captação" } });
  const valueInput = document.querySelector<HTMLInputElement>('input[inputmode="numeric"]');
  expect(valueInput).not.toBeNull();
  fireEvent.change(valueInput!, { target: { value: "50000000" } });
  await user.click(screen.getByRole("button", { name: /Próximo/i }));

  // Step 4: Endereço
  await waitFor(() => {
    expect(document.querySelector('input[name="address_postal_code"]')).not.toBeNull();
  });
  for (const [name, value] of Object.entries({
    address_postal_code: "01310-100",
    address_street: "Av Paulista",
    address_number: "1000",
    address_neighborhood: "Bela Vista",
    address_city: "São Paulo",
    address_state_code: "SP",
  })) {
    const el = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    expect(el).not.toBeNull();
    fireEvent.change(el!, { target: { value } });
  }
  await user.click(screen.getByRole("button", { name: /Próximo/i }));

  // Step 5: Mídia
  expect(screen.queryByText(/PropertyDetails/i)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Próximo/i }));
}

describe("CaptacaoWizard — corretor captador opcional e erro descritivo", () => {
  it("não pré-seleciona admin sem perfil de corretor e permite concluir sem captador", async () => {
    const user = userEvent.setup();
    mocks.captacaoCriar.mockResolvedValue({ data: { data: { id: "prop-cap-1" } } });

    render(<CaptacaoWizard open onClose={vi.fn()} initialOwnerLeadId="owner-1" />);

    await advanceToStep6(user);

    expect(
      screen.getByText(/Nenhum corretor cadastrado ou ativo nesta imobiliária ainda/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sincronizar equipe" })).toBeInTheDocument();
    expect(screen.getByText(/Nenhum corretor vinculado/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Registrar Captação" }));

    await waitFor(() => expect(mocks.captacaoCriar).toHaveBeenCalledOnce());
    expect(mocks.captacaoCriar.mock.calls[0][0].capturing_brokers).toEqual([]);
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Captação registrada com sucesso");
  });

  it("exibe erro descritivo via notifyApiError em vez de 'Request failed with status code'", async () => {
    const user = userEvent.setup();
    mocks.captacaoCriar.mockRejectedValue({
      message: "Request failed with status code 400",
      response: {
        status: 400,
        data: { message: "invalid capturing broker for tenant: broker admin-no-broker not found" },
      },
    });

    render(<CaptacaoWizard open onClose={vi.fn()} initialOwnerLeadId="owner-1" />);

    await advanceToStep6(user);
    await user.click(screen.getByRole("button", { name: "Registrar Captação" }));

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Erro ao registrar captação: O corretor captador selecionado não está cadastrado ou ativo nesta imobiliária. Selecione um corretor válido ou remova o vínculo para adicioná-lo depois.",
    );
  });
});
