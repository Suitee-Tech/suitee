import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as authService from "../../../../shared/services/auth.service";
import { PortalSecurityBanner } from "../dashboard/PortalSecurityBanner";
import { clearPortal2FADismissal, publishPortalMFAStatus } from "../../hooks/usePortalMFAStatus";
import { PortalSecurityOnboardingDialog } from "./PortalSecurityOnboardingDialog";

const mocks = vi.hoisted(() => ({
  user: { id: "portal-client-1", email: "cliente@example.com", name: "Cliente", role: "Cliente" },
  refreshUserData: vi.fn().mockResolvedValue(undefined),
  portalGet: vi.fn(),
}));

vi.mock("../../context/PortalAuthContext", () => ({
  usePortalAuth: () => ({ user: mocks.user, refreshUserData: mocks.refreshUserData }),
}));
vi.mock("../../services/portal-api", () => ({
  default: { get: mocks.portalGet, post: vi.fn() },
  unwrapPortalData: (response: any) => response?.data?.data ?? response?.data,
}));
vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,iVBORw0KGgo=") },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe("PortalSecurityOnboardingDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    clearPortal2FADismissal();
    publishPortalMFAStatus(null, null);
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("abre o assistente para cadastrar e-mail ou aplicativo TOTP após login por código sem 2FA", async () => {
    let mfaEnabled = false;
    const getStatusSpy = vi.spyOn(authService, "getMFAStatus").mockImplementation(async () => ({
      enabled: mfaEnabled,
      method: mfaEnabled ? "email" : "",
      has_totp: false,
      has_password: false,
      email_verified: true,
      recovery_codes_remaining: mfaEnabled ? 1 : 0,
      enforced_by_company: false,
    }));
    const initTotpSpy = vi.spyOn(authService, "initAuthenticatedTOTPSetup").mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauth_uri: "otpauth://totp/Suitee:cliente@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Suitee",
      issuer: "Suitee",
      account_name: "cliente@example.com",
    });
    const reqEmailSpy = vi.spyOn(authService, "requestAuthenticatedEmail2FA").mockResolvedValue(undefined);
    const confirmEmailSpy = vi.spyOn(authService, "confirmAuthenticatedEmail2FA").mockImplementation(async () => {
      mfaEnabled = true;
      return {
        enabled: true,
        method: "email",
        recovery_codes: ["AAAA-BBBB"],
      };
    });

    render(
      <MemoryRouter>
        <PortalSecurityOnboardingDialog termsResolved={true} />
        <PortalSecurityBanner />
      </MemoryRouter>,
    );

    await screen.findByText("Proteja seu acesso com verificação em duas etapas");
    expect(screen.getByRole("button", { name: "Aplicativo TOTP" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Código por e-mail" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Código por e-mail" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar código de confirmação" }));
    await waitFor(() => expect(reqEmailSpy).toHaveBeenCalledTimes(1));

    const otpInput = document.querySelector("input[maxlength='6']") as HTMLInputElement;
    expect(otpInput).toBeTruthy();
    fireEvent.change(otpInput, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e ativar 2FA" }));

    await waitFor(() => expect(confirmEmailSpy).toHaveBeenCalledTimes(1));
    await screen.findByText("Autenticação em duas etapas ativada");
    expect(screen.getByText("AAAA-BBBB")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Confirmo que salvei meus códigos de recuperação em segurança."));
    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));

    await waitFor(() => {
      expect(screen.queryByText("Proteja seu acesso com verificação em duas etapas")).not.toBeInTheDocument();
      expect(screen.queryByText("Reforce a segurança da sua conta")).not.toBeInTheDocument();
    });

    getStatusSpy.mockRestore();
    initTotpSpy.mockRestore();
  });

  it("permite adiar com 'Configurar depois' e mantém o banner de acesso no dashboard", async () => {
    vi.spyOn(authService, "getMFAStatus").mockResolvedValue({
      enabled: false,
      method: "",
      has_totp: false,
      has_password: false,
      email_verified: true,
      recovery_codes_remaining: 0,
      enforced_by_company: false,
    });
    vi.spyOn(authService, "initAuthenticatedTOTPSetup").mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauth_uri: "otpauth://totp/Suitee:cliente@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Suitee",
      issuer: "Suitee",
      account_name: "cliente@example.com",
    });

    render(
      <MemoryRouter>
        <PortalSecurityOnboardingDialog termsResolved={true} />
        <PortalSecurityBanner />
      </MemoryRouter>,
    );

    const deferBtn = await screen.findByRole("button", { name: "Configurar depois" });
    fireEvent.click(deferBtn);

    await waitFor(() => {
      expect(screen.queryByText("Proteja seu acesso com verificação em duas etapas")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Reforce a segurança da sua conta")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ativar verificação em duas etapas/i })).toHaveAttribute(
      "href",
      "/portal/perfil?tab=seguranca",
    );
  });

  it("não abre quando resposta de status não corresponde a objeto MFA válido", async () => {
    vi.spyOn(authService, "getMFAStatus").mockResolvedValue([] as any);

    render(
      <MemoryRouter>
        <PortalSecurityOnboardingDialog termsResolved={true} />
        <PortalSecurityBanner />
      </MemoryRouter>,
    );

    await waitFor(() => expect(authService.getMFAStatus).toHaveBeenCalled());
    expect(screen.queryByText("Proteja seu acesso com verificação em duas etapas")).not.toBeInTheDocument();
    expect(screen.queryByText("Reforce a segurança da sua conta")).not.toBeInTheDocument();
  });
});
