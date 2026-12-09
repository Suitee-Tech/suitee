import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { lookupCep } from "../services/cep.service";
import { Onboarding } from "./Onboarding";
import { Empresas } from "./Empresas";
import { CompanyTab } from "./Settings/CompanyTab";

beforeAll(() => {
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= vi.fn();
});

const mockUseAuth = vi.fn();
vi.mock("../context/AuthContext", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: { logoUrl: "" },
    updateTheme: vi.fn(),
    refreshTheme: vi.fn(),
  }),
}));

vi.mock("../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({ can: () => true }),
}));

vi.mock("./Settings/company/TeamSection", () => ({
  TeamSection: () => null,
}));

vi.mock("./Settings/company/GroupsSection", () => ({
  GroupsSection: () => null,
}));

vi.mock("../services/cep.service", () => ({
  lookupCep: vi.fn(),
}));

vi.mock("../services/auth.service", () => ({
  createCompany: vi.fn(),
}));

vi.mock("../services/settings.service", () => ({
  settingsService: {
    listGroups: vi.fn().mockResolvedValue([]),
    listInvitations: vi.fn().mockResolvedValue([]),
    listCompanyMembers: vi.fn().mockResolvedValue([]),
    getCompanySettings: vi.fn().mockResolvedValue({}),
    updateCompanyAccount: vi.fn().mockResolvedValue({}),
    updateCompanySettings: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("../services/lead.service", () => ({
  leadService: {
    updateRouletteConfig: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const mockedLookupCep = vi.mocked(lookupCep);

const CEP_RESULT = {
  cep: "03337-000",
  street: "Rua Serra de Bragança",
  neighborhood: "Vila Gomes Cardim",
  city: "São Paulo",
  stateCode: "SP",
  state: "São Paulo",
};

describe("Autopreenchimento de CEP no cadastro e edição de empresa", () => {
  beforeEach(() => {
    mockedLookupCep.mockReset();
    mockedLookupCep.mockResolvedValue(CEP_RESULT);
    mockUseAuth.mockReturnValue({
      user: {
        id: "u1",
        email: "fundador@suitee.test",
        permission: "owner",
        current_company_id: "c1",
      },
      companies: [
        {
          id: "c1",
          name: "Suitee Matriz",
          legal_name: "Suitee Matriz Ltda",
          tax_id: "11222333000181",
          email: "contato@suitee.test",
          phone: "11999998888",
          address: {
            street: "Av. Paulista",
            number: "1000",
            complement: "",
            district: "Bela Vista",
            city: "São Paulo",
            state: "SP",
            zip_code: "01310-100",
          },
        },
      ],
      selectCompany: vi.fn(),
      logout: vi.fn(),
      refreshUserData: vi.fn(),
    });
  });

  it("Onboarding (passo 2 - Endereço Comercial) preenche rua, bairro, cidade e estado pelo CEP", async () => {
    render(
      <MemoryRouter>
        <Onboarding />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/Nome Fantasia/i), { target: { value: "Suitee Imóveis" } });
    fireEvent.change(screen.getByLabelText(/Razão Social/i), { target: { value: "Suitee Negócios Ltda" } });
    fireEvent.change(screen.getByLabelText(/CNPJ/i), { target: { value: "11222333000181" } });
    fireEvent.change(screen.getByLabelText(/Telefone Comercial/i), { target: { value: "11999998888" } });

    const nextBtn = screen.getByRole("button", { name: /Próximo Passo/i });
    await waitFor(() => expect(nextBtn).not.toBeDisabled());
    fireEvent.click(nextBtn);

    await screen.findByText("Endereço Comercial");
    expect(screen.getByRole("combobox", { name: /Estado/i })).toHaveTextContent("UF");
    fireEvent.change(screen.getByLabelText(/^CEP/i), { target: { value: "03337000" } });

    await waitFor(() => {
      expect(mockedLookupCep).toHaveBeenCalledWith("03337000");
      expect((screen.getByLabelText(/Rua \/ Logradouro/i) as HTMLInputElement).value).toBe(CEP_RESULT.street);
      expect((screen.getByLabelText(/Bairro/i) as HTMLInputElement).value).toBe(CEP_RESULT.neighborhood);
      expect((screen.getByLabelText(/Cidade/i) as HTMLInputElement).value).toBe(CEP_RESULT.city);
      expect(screen.getByRole("combobox", { name: /Estado/i })).toHaveTextContent("SP");
    });
  });

  it("Empresas (modal Nova Empresa - passo 2) preenche endereço comercial pelo CEP", async () => {
    render(
      <MemoryRouter>
        <Empresas />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getAllByRole("button", { name: /Nova Empresa/i })[0]);

    fireEvent.change(screen.getByLabelText(/Nome Fantasia/i), { target: { value: "Suitee Filial" } });
    fireEvent.change(screen.getByLabelText(/Razão Social/i), { target: { value: "Suitee Filial Ltda" } });
    fireEvent.change(screen.getByLabelText(/CNPJ/i), { target: { value: "11222333000181" } });
    fireEvent.change(screen.getByLabelText(/^Telefone/i), { target: { value: "11999998888" } });
    fireEvent.change(screen.getByLabelText(/E-mail da Empresa/i), { target: { value: "filial@suitee.test" } });

    fireEvent.click(screen.getByRole("button", { name: /^Próximo/i }));

    await screen.findByText("Endereço Comercial");
    expect(screen.getByRole("combobox", { name: /Estado/i })).toHaveTextContent("UF");
    fireEvent.change(screen.getByLabelText(/^CEP/i), { target: { value: "03337000" } });

    await waitFor(() => {
      expect(mockedLookupCep).toHaveBeenCalledWith("03337000");
      expect((screen.getByLabelText(/Rua \/ Logradouro/i) as HTMLInputElement).value).toBe(CEP_RESULT.street);
      expect((screen.getByLabelText(/Bairro/i) as HTMLInputElement).value).toBe(CEP_RESULT.neighborhood);
      expect((screen.getByLabelText(/Cidade/i) as HTMLInputElement).value).toBe(CEP_RESULT.city);
      expect(screen.getByRole("combobox", { name: /Estado/i })).toHaveTextContent("SP");
    });
  });

  it("CompanyTab (Configurações) preserva endereço inicial no blur sem edição e preenche ao alterar CEP", async () => {
    const onChange = vi.fn();
    render(<CompanyTab onChange={onChange} />);

    const cepInput = await screen.findByLabelText("CEP");
    await waitFor(() => expect((cepInput as HTMLInputElement).value).toBe("01310-100"));

    // Apenas focar e sair sem alterar não deve consultar nem sobrescrever endereço salvo
    fireEvent.blur(cepInput);
    expect(mockedLookupCep).not.toHaveBeenCalled();

    fireEvent.change(cepInput, { target: { value: "03337000" } });

    await waitFor(() => {
      expect(mockedLookupCep).toHaveBeenCalledWith("03337000");
      expect((screen.getByLabelText("Logradouro") as HTMLInputElement).value).toBe(CEP_RESULT.street);
      expect((screen.getByLabelText("Bairro") as HTMLInputElement).value).toBe(CEP_RESULT.neighborhood);
      expect((screen.getByLabelText("Cidade") as HTMLInputElement).value).toBe(CEP_RESULT.city);
      expect((screen.getByLabelText("Estado") as HTMLInputElement).value).toBe("SP");
    });
    expect(onChange).toHaveBeenCalled();
  });
});
