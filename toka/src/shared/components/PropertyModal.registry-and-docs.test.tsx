import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropertyModal } from "./PropertyModal";

const mocks = vi.hoisted(() => ({
  addProperty: vi.fn(),
  updateProperty: vi.fn(),
  setProperties: vi.fn(),
  uploadDocument: vi.fn(),
  getByEntity: vi.fn(),
  deleteDocument: vi.fn(),
  syncBrokers: vi.fn(),
  refreshBrokers: vi.fn(),
}));

vi.mock("../context/PropertiesContext", () => ({
  usePropertiesContext: () => ({
    addProperty: mocks.addProperty,
    updateProperty: mocks.updateProperty,
    setProperties: mocks.setProperties,
  }),
}));

vi.mock("../context/LeadsContext", () => ({
  useLeadsContext: () => ({ leads: [] }),
}));

vi.mock("../context/AgentsContext", () => ({
  useAgentsContext: () => ({
    agents: [],
    registeredBrokers: [],
    syncBrokers: mocks.syncBrokers,
    refreshBrokers: mocks.refreshBrokers,
  }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "user-1", current_company_id: "tenant-1" } }),
}));

vi.mock("../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: () => true,
    profile: "admin",
    isLoading: false,
  }),
}));

vi.mock("../hooks/useRequestScopeGuard", () => ({
  useRequestScopeGuard: () => () => () => true,
}));

vi.mock("./MapPinPicker", () => ({
  MapPinPicker: () => null,
}));

vi.mock("./DocumentViewerDialog", () => ({
  DocumentViewerDialog: () => null,
}));

vi.mock("../services/document.service", () => ({
  documentService: {
    upload: mocks.uploadDocument,
    getByEntity: mocks.getByEntity,
    delete: mocks.deleteDocument,
    getPresignedDownloadUrl: vi.fn(),
  },
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  mocks.addProperty.mockReset();
  mocks.updateProperty.mockReset();
  mocks.setProperties.mockReset();
  mocks.uploadDocument.mockReset();
  mocks.getByEntity.mockReset();
  mocks.deleteDocument.mockReset();
  mocks.syncBrokers.mockReset().mockResolvedValue(undefined);
  mocks.refreshBrokers.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderModal(property?: Parameters<typeof PropertyModal>[0]["property"]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PropertyModal isOpen onClose={vi.fn()} property={property} />
    </QueryClientProvider>,
  );
}

function fillRequiredFields(container: HTMLElement) {
  const values = {
    title: "Apartamento Vila Nova",
    "address.street": "Rua Afonso Braz",
    "address.number": "420",
    "address.neighborhood": "Vila Nova Conceição",
    "address.city": "São Paulo",
    "address.stateCode": "SP",
    "address.postalCode": "04511000",
  };
  for (const [name, value] of Object.entries(values)) {
    const input = container.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    expect(input).not.toBeNull();
    fireEvent.change(input!, { target: { value } });
  }
}

describe("PropertyModal — registro em cartório e documentos do imóvel", () => {
  it("cadastra imóvel com matrícula, cartório e documento anexado", async () => {
    const user = userEvent.setup();
    mocks.addProperty.mockResolvedValue({
      id: "prop-created-1",
      title: "Apartamento Vila Nova",
      legal: { registrationNumber: "Matrícula 45.821", notaryOffice: "4º CRI - SP" },
    });
    mocks.uploadDocument.mockResolvedValue({ id: "doc-uploaded-1" });

    const { container } = renderModal();
    fillRequiredFields(container);

    await user.type(
      screen.getByLabelText(/Número de registro no cartório/i),
      "Matrícula 45.821",
    );
    await user.type(
      screen.getByLabelText(/Cartório de Registro/i),
      "4º CRI - SP",
    );

    const docFile = new File(["%PDF-1.4"], "matricula-45821.pdf", { type: "application/pdf" });
    await user.upload(screen.getByTestId("property-document-upload-input"), docFile);

    expect(screen.getByDisplayValue("matricula-45821")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Criar Imóvel" }));

    await waitFor(() => expect(mocks.addProperty).toHaveBeenCalledOnce());
    expect(mocks.addProperty).toHaveBeenCalledWith(
      expect.objectContaining({
        legal: expect.objectContaining({
          registrationNumber: "Matrícula 45.821",
          notaryOffice: "4º CRI - SP",
        }),
      }),
    );

    await waitFor(() => expect(mocks.uploadDocument).toHaveBeenCalledOnce());
    expect(mocks.uploadDocument).toHaveBeenCalledWith(docFile, {
      name: "matricula-45821",
      category: "juridico",
      entity_id: "prop-created-1",
      entity_type: "property",
      source: "toca-core",
    });
  });

  it("edita matrícula existente, remove documento marcado e envia novo documento", async () => {
    const user = userEvent.setup();
    mocks.getByEntity.mockResolvedValue({
      data: [
        {
          id: "doc-existing-1",
          name: "IPTU anterior",
          category: "fiscal",
          file_type: "application/pdf",
          file_size: 2048,
          storage_key: "t1/fiscal/old.pdf",
          upload_date: "2026-10-01T10:00:00Z",
          created_at: "2026-10-01T10:00:00Z",
        },
      ],
    });
    mocks.updateProperty.mockResolvedValue({ id: "prop-edit-1" });
    mocks.uploadDocument.mockResolvedValue({ id: "doc-new-2" });
    mocks.deleteDocument.mockResolvedValue({});

    renderModal({
      id: "prop-edit-1",
      title: "Casa Jardim Europa",
      address: {
        street: "Rua Alemanha",
        number: "120",
        neighborhood: "Jardim Europa",
        city: "São Paulo",
        state: "São Paulo",
        stateCode: "SP",
        postalCode: "01448000",
        country: "Brasil",
        countryCode: "BR",
      },
      price: 2500000,
      type: "Casa",
      status: "Disponível",
      beds: 3,
      baths: 3,
      area: 280,
      image: "",
      images: [],
      videos: [],
      legal: {
        registrationNumber: "Matrícula 10.200",
        notaryOffice: "1º CRI",
        deedStatus: "regular",
      },
    });

    const regInput = screen.getByLabelText(/Número de registro no cartório/i) as HTMLInputElement;
    expect(regInput.value).toBe("Matrícula 10.200");

    await waitFor(() => expect(screen.getByText("IPTU anterior")).toBeInTheDocument());

    await user.clear(regInput);
    await user.type(regInput, "Matrícula 10.999");

    await user.click(screen.getByRole("button", { name: /Marcar IPTU anterior para remoção/i }));
    const newDoc = new File(["%PDF-1.4"], "certidao-onus.pdf", { type: "application/pdf" });
    await user.upload(screen.getByTestId("property-document-upload-input"), newDoc);

    await user.click(screen.getByRole("button", { name: "Salvar Alterações" }));

    await waitFor(() => expect(mocks.updateProperty).toHaveBeenCalledOnce());
    expect(mocks.updateProperty).toHaveBeenCalledWith(
      "prop-edit-1",
      expect.objectContaining({
        legal: {
          registrationNumber: "Matrícula 10.999",
          notaryOffice: "1º CRI",
          deedStatus: "regular",
        },
      }),
    );
    await waitFor(() => expect(mocks.uploadDocument).toHaveBeenCalledOnce());
    expect(mocks.deleteDocument).toHaveBeenCalledWith("doc-existing-1");
  });

  it("exibe labels completos de garantias ao marcar Locação e envia seleção e observações", async () => {
    const user = userEvent.setup();
    mocks.addProperty.mockResolvedValue({
      id: "prop-rent-1",
      title: "Apartamento Locação",
    });

    const { container } = renderModal();
    fillRequiredFields(container);

    await user.click(screen.getByRole("checkbox", { name: "Locação" }));

    expect(screen.getByText("Condomínio (R$/mês)")).toBeInTheDocument();
    expect(screen.getByText("Garantias locatícias aceitas neste imóvel")).toBeInTheDocument();
    expect(screen.getByText(/Art\. 37 da Lei nº 8\.245\/1991/i)).toBeInTheDocument();
    expect(screen.getByText(/Seguro-incêndio/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Título de capitalização/i, pressed: false }),
    );
    await user.type(
      screen.getByLabelText(/Observações sobre garantias/i),
      "Capitalização equivalente a 6x o pacote.",
    );

    await user.click(screen.getByRole("button", { name: "Criar Imóvel" }));

    await waitFor(() => expect(mocks.addProperty).toHaveBeenCalledOnce());
    expect(mocks.addProperty).toHaveBeenCalledWith(
      expect.objectContaining({
        acceptedGuarantees: ["TITULO_CAPITALIZACAO"],
        guaranteeNotes: "Capitalização equivalente a 6x o pacote.",
      }),
    );
  });

  it("mostra orientação quando não há corretores, exibe erro inline em linha vazia e alerta ID inválido", async () => {
    const user = userEvent.setup();
    const { container } = renderModal({
      id: "prop-stale-broker",
      title: "Sala Comercial Centro",
      address: {
        street: "Rua XV",
        number: "10",
        neighborhood: "Centro",
        city: "Curitiba",
        state: "Paraná",
        stateCode: "PR",
        postalCode: "80020000",
        country: "Brasil",
        countryCode: "BR",
      },
      price: 500000,
      type: "Comercial",
      status: "Disponível",
      beds: 0,
      baths: 1,
      area: 45,
      image: "",
      images: [],
      videos: [],
      capturingBrokers: [{ id: "deadbeef-1234-5678", role: "captador" }],
    });

    expect(
      screen.getByText(/Nenhum corretor cadastrado ou ativo nesta imobiliária ainda/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Corretor não encontrado na equipe \(deadbeef\)/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Este vínculo não existe mais na equipe ativa/i),
    ).toBeInTheDocument();

    // Sincronizar equipe aciona sync + refresh
    await user.click(screen.getByRole("button", { name: "Sincronizar equipe" }));
    await waitFor(() => expect(mocks.syncBrokers).toHaveBeenCalledOnce());
    expect(mocks.refreshBrokers).toHaveBeenCalledOnce();

    // Remove o vínculo inválido, adiciona linha vazia dentro de "Corretores Captadores" e tenta salvar → erro inline visível
    await user.click(screen.getByRole("button", { name: "Remover corretor captador" }));
    const brokersSection = screen.getByText(/Corretores Captadores/i).closest("div")!.parentElement!;
    await user.click(within(brokersSection).getByRole("button", { name: "Adicionar" }));
    expect(container.querySelector('input[name="capturingBrokers.0.id"]')).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Salvar Alterações" }));

    await waitFor(() =>
      expect(
        screen.getByText("Selecione um corretor válido ou remova esta linha."),
      ).toBeInTheDocument(),
    );
    expect(mocks.updateProperty).not.toHaveBeenCalled();
  });
});
