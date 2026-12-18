import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { portalService, type PortalUser } from "../services/portal.service";
import { publishPortalMFAStatus } from "../hooks/usePortalMFAStatus";
import { PortalProfile } from "./PortalProfile";

const mocks = vi.hoisted(() => ({
  user: null as PortalUser | null,
  get: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
  refreshUserData: vi.fn(),
}));

vi.mock("../services/portal-api", () => ({
  default: { get: mocks.get, patch: mocks.patch, post: mocks.post },
  unwrapPortalData: (response: any) => response?.data?.data ?? response?.data,
}));
vi.mock("../context/PortalAuthContext", () => ({
  usePortalAuth: () => ({ user: mocks.user, refreshUserData: mocks.refreshUserData }),
}));
vi.mock("../components/MarketingConsentCard", () => ({ MarketingConsentCard: () => null }));
vi.mock("../components/LGPDDataExportCard", () => ({ LGPDDataExportCard: () => null }));
vi.mock("../components/DeleteAccountCard", () => ({ DeleteAccountCard: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

async function loadUser(raw: Record<string, unknown>) {
  mocks.get.mockResolvedValueOnce({ data: { data: { id: "client", ...raw } } });
  mocks.user = await portalService.getCurrentUser();
}

function profile() {
  return <MemoryRouter><PortalProfile /></MemoryRouter>;
}

function edit() {
  fireEvent.click(screen.getByRole("button", { name: "Editar dados" }));
}

describe("PortalProfile name editing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.get.mockReset();
    mocks.user = null;
    publishPortalMFAStatus(null, null);
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    mocks.patch.mockResolvedValue({});
    mocks.refreshUserData.mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("loads legacy names separately and saves without duplicating the surname", async () => {
    await loadUser({ firstname: "Lucas Mendes Barros", lastname: "", fullname: "Lucas Mendes Barros" });
    const view = render(profile());
    edit();
    expect(screen.getByLabelText(/^Nome\s*\*?$/)).toHaveValue("Lucas");
    expect(screen.getByLabelText(/^Sobrenome/)).toHaveValue("Mendes Barros");

    fireEvent.change(screen.getByLabelText(/^Nome\s*\*?$/), { target: { value: "Luís" } });
    mocks.refreshUserData.mockImplementationOnce(async () => {
      await loadUser({ firstname: "Luís", lastname: "Mendes Barros", fullname: "Luís Mendes Barros" });
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith("/auth/me", expect.objectContaining({
      firstname: "Luís", lastname: "Mendes Barros",
    })));
    await screen.findByRole("button", { name: "Editar dados" });
    view.rerender(profile());
    edit();
    expect(screen.getByLabelText(/^Nome\s*\*?$/)).toHaveValue("Luís");
    expect(screen.getByLabelText(/^Sobrenome/)).toHaveValue("Mendes Barros");
  });

  it("uses the current account when it loads after the initial render", async () => {
    const view = render(profile());
    await loadUser({ firstname: "Lucas Mendes Barros", lastname: "" });
    view.rerender(profile());
    edit();
    expect(screen.getByLabelText(/^Nome\s*\*?$/)).toHaveValue("Lucas");
    expect(screen.getByLabelText(/^Sobrenome/)).toHaveValue("Mendes Barros");
  });

  it("discards cancelled changes when reopening the form", async () => {
    await loadUser({ firstname: "Lucas", lastname: "Mendes Barros" });
    render(profile());
    edit();
    fireEvent.change(screen.getByLabelText(/^Nome\s*\*?$/), { target: { value: "Outro" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    edit();
    expect(screen.getByLabelText(/^Nome\s*\*?$/)).toHaveValue("Lucas");
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it("preserves compound first names already stored separately", async () => {
    await loadUser({ firstname: "Maria Clara", lastname: "de Souza" });
    render(profile());
    edit();
    expect(screen.getByLabelText(/^Nome\s*\*?$/)).toHaveValue("Maria Clara");
    expect(screen.getByLabelText(/^Sobrenome/)).toHaveValue("de Souza");
  });

  it("exibe aba Segurança e 2FA visível e fluxo de definir senha inicial sem senha atual para cliente OTP", async () => {
    await loadUser({ firstname: "Cliente", lastname: "OTP", has_password: false });
    mocks.get.mockImplementation(async (url: string) => {
      if (url === "/auth/2fa/status") {
        return {
          data: {
            data: {
              enabled: false,
              method: "",
              has_totp: false,
              has_password: false,
              email_verified: true,
              recovery_codes_remaining: 0,
              enforced_by_company: false,
            },
          },
        };
      }
      return { data: { data: {} } };
    });
    mocks.post.mockResolvedValue({ data: { data: {} } });

    render(<MemoryRouter initialEntries={["/portal/perfil"]}><PortalProfile /></MemoryRouter>);

    const securityTab = screen.getByRole("tab", { name: /Segurança e 2FA/i });
    fireEvent.click(securityTab);

    await screen.findByText("Autenticação em duas etapas (2FA)");
    expect(screen.getByText("Definir senha de acesso")).toBeInTheDocument();
    expect(screen.queryByLabelText("Senha atual")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Enviar código por e-mail" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith("/auth/security-code/request", {}));

    fireEvent.change(screen.getByLabelText(/Código de segurança/i), { target: { value: "654321" } });
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "PortalForte1!" } });
    fireEvent.change(screen.getByLabelText("Confirmar nova senha"), { target: { value: "PortalForte1!" } });
    fireEvent.click(screen.getByRole("button", { name: "Definir senha" }));

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("/settings/change-password", {
        new_password: "PortalForte1!",
        security_code: "654321",
      }),
    );

    const statusCalls = mocks.get.mock.calls.filter(([url]) => url === "/auth/2fa/status");
    expect(statusCalls).toHaveLength(3);
  });

  it("aguarda resolução de has_password antes de exibir Senha atual e oferece link de redefinição quando já há senha", async () => {
    await loadUser({ firstname: "Cliente", lastname: "Legado", email: "cliente@example.com" });
    const statusResolvers: Array<(val: unknown) => void> = [];
    mocks.get.mockImplementation(
      (url: string) =>
        new Promise((resolve) => {
          if (url === "/auth/2fa/status") {
            statusResolvers.push(resolve);
          } else {
            resolve({ data: { data: {} } });
          }
        }),
    );
    mocks.post.mockResolvedValue({ data: { data: {} } });

    render(<MemoryRouter initialEntries={["/portal/perfil?tab=seguranca"]}><PortalProfile /></MemoryRouter>);

    await screen.findByText("Carregando opções de senha...");
    expect(screen.queryByLabelText("Senha atual")).not.toBeInTheDocument();

    const payload = {
      data: {
        data: {
          enabled: true,
          method: "totp",
          has_totp: true,
          has_password: true,
          email_verified: true,
          recovery_codes_remaining: 8,
          enforced_by_company: false,
        },
      },
    };
    statusResolvers.forEach((resolve) => resolve(payload));

    const resetBtn = await screen.findByRole("button", { name: /Esqueceu sua senha\? Receber link por e-mail/i });
    fireEvent.click(resetBtn);
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("/auth/forgot-password", {
        email: "cliente@example.com",
        portal: true,
      }),
    );
  });
});
