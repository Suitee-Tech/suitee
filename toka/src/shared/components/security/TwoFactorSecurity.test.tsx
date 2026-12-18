import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import QRCode from "qrcode";
import { PasswordRequirementsList } from "./PasswordRequirementsList";
import { TwoFactorChallengeStep } from "./TwoFactorChallengeStep";
import { TwoFactorSettingsCard } from "./TwoFactorSettingsCard";
import { TwoFactorSetupWizard } from "./TwoFactorSetupWizard";
import * as authService from "../../services/auth.service";

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,iVBORw0KGgo="),
  },
}));

describe("PasswordRequirementsList", () => {
  it("marca requisitos conforme a complexidade da senha é atendida", () => {
    const { rerender } = render(<PasswordRequirementsList password="abc" />);
    expect(screen.getByText("Uma letra maiúscula").parentElement?.className).toContain("text-muted-foreground");

    rerender(<PasswordRequirementsList password="Forte123!" />);
    expect(screen.getByText("Pelo menos 8 caracteres").parentElement?.className).toContain("text-status-ok");
    expect(screen.getByText("Uma letra maiúscula").parentElement?.className).toContain("text-status-ok");
    expect(screen.getByText("Uma letra minúscula").parentElement?.className).toContain("text-status-ok");
    expect(screen.getByText("Um número").parentElement?.className).toContain("text-status-ok");
    expect(screen.getByText("Um caractere especial (!@#$...)").parentElement?.className).toContain("text-status-ok");
  });
});

describe("TwoFactorChallengeStep", () => {
  it("permite alternar para e-mail ou código de recuperação e validar", async () => {
    const onVerify = vi.fn().mockResolvedValue(undefined);
    const onSendEmailCode = vi.fn().mockResolvedValue(undefined);
    const onBack = vi.fn();

    render(
      <TwoFactorChallengeStep
        preferredMethod="totp"
        availableMethods={["totp", "email", "recovery"]}
        maskedEmail="c***@suitee.com.br"
        onVerify={onVerify}
        onSendEmailCode={onSendEmailCode}
        onBack={onBack}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "E-mail" }));
    await waitFor(() => expect(onSendEmailCode).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("tab", { name: "Recuperação" }));
    fireEvent.change(screen.getByPlaceholderText("XXXX-XXXX"), { target: { value: "abcd-efgh" } });
    fireEvent.click(screen.getByRole("button", { name: "Verificar e entrar" }));

    await waitFor(() => expect(onVerify).toHaveBeenCalledExactlyOnceWith("recovery", "ABCD-EFGH"));
  });
});

describe("TwoFactorSetupWizard", () => {
  it("evita overflow horizontal na chave manual TOTP e nos botões de ação", async () => {
    const spy = vi.spyOn(authService, "initAuthenticatedTOTPSetup").mockResolvedValue({
      secret: "P6SKWZXKGJQ22URLDXWX4GBKAMJHFC5BQGNNXT4TMBHIBQAAAAAA",
      otpauth_uri: "otpauth://totp/Suitee:user@suitee.com.br?secret=P6SKWZXKGJQ22URLDXWX4GBKAMJHFC5BQGNNXT4TMBHIBQAAAAAA&issuer=Suitee",
      issuer: "Suitee",
      account_name: "user@suitee.com.br",
    });

    const { container } = render(
      <TwoFactorSetupWizard onCompleted={vi.fn()} onCancel={vi.fn()} />,
    );

    const secretNode = await screen.findByText("P6SKWZXKGJQ22URLDXWX4GBKAMJHFC5BQGNNXT4TMBHIBQAAAAAA");
    expect(QRCode.toDataURL).toHaveBeenCalled();
    expect(secretNode.className).toContain("break-all");
    expect(secretNode.className).toContain("min-w-0");

    const copyBtn = screen.getByRole("button", { name: "Copiar chave manual" });
    expect(copyBtn.className).toContain("shrink-0");

    const submitBtn = screen.getByRole("button", { name: "Confirmar e ativar 2FA" });
    expect(submitBtn.className).toContain("sm:flex-1");
    expect(container.querySelector("form")?.className).toContain("min-w-0");

    spy.mockRestore();
  });
});

describe("TwoFactorSettingsCard", () => {
  it("não entra em loop ao receber onStatusChange recriado a cada renderização", async () => {
    const statusSpy = vi.spyOn(authService, "getMFAStatus").mockResolvedValue({
      enabled: true,
      method: "totp",
      has_totp: true,
      has_password: false,
      email_verified: true,
      recovery_codes_remaining: 8,
      enforced_by_company: false,
    });

    const Wrapper = ({ tick }: { tick: number }) => (
      <TwoFactorSettingsCard onStatusChange={() => { void tick; }} />
    );

    const { rerender } = render(<Wrapper tick={1} />);
    await screen.findByText("Autenticação em duas etapas (2FA)");
    rerender(<Wrapper tick={2} />);
    rerender(<Wrapper tick={3} />);

    expect(statusSpy).toHaveBeenCalledTimes(1);
    statusSpy.mockRestore();
  });
});
