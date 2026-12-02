import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  useAgentsContext: () => ({ agents: [] }),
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
});
