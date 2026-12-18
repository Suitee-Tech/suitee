import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

const mockLogin = vi.fn();
const mockRegister = vi.fn();
const mockVerifyEmail = vi.fn();
const mockResendVerification = vi.fn();
const mockNavigate = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    login: mockLogin,
    register: mockRegister,
    verifyEmail: mockVerifyEmail,
    isAuthenticated: false,
    isLoading: false,
    user: null,
    companies: [],
  }),
}));

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({ theme: {} }),
  DEFAULT_THEME: { loginTagline: "Suitee", loginSubtitle: "Gestão" },
}));

vi.mock("../loginBanners", () => ({
  resolveLoginBanner: () => null,
}));

vi.mock("../services/auth.service", async () => {
  const actual = await vi.importActual<typeof import("../services/auth.service")>("../services/auth.service");
  return {
    ...actual,
    resendEmailVerification: (...args: unknown[]) => mockResendVerification(...args),
  };
});

vi.mock("react-router", async () => {
  const actual = await vi.importActual<typeof import("react-router")>("react-router");
  return { ...actual, useNavigate: () => mockNavigate };
});

import { Login } from "./Login";

describe("Login email verification flow (Cognito + Resend)", () => {
  beforeEach(() => {
    mockLogin.mockReset();
    mockRegister.mockReset();
    mockVerifyEmail.mockReset();
    mockResendVerification.mockReset();
    mockNavigate.mockReset();
  });

  it("abre a tela de código de 6 dígitos quando login retorna EMAIL_NOT_VERIFIED", async () => {
    mockLogin.mockRejectedValue({
      response: {
        status: 403,
        data: {
          message: "Confirme seu e-mail",
          data: {
            code: "EMAIL_NOT_VERIFIED",
            requires_verification: true,
            email: "usuario@suitee.com.br",
          },
        },
      },
    });
    mockVerifyEmail.mockResolvedValue({ access_token: "acc-verified-1" });

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText(/E-mail Corporativo/i), "usuario@suitee.com.br");
    await userEvent.type(screen.getByLabelText(/^Senha$/i), "SenhaForte1!");
    await userEvent.click(screen.getByRole("button", { name: /Entrar na conta/i }));

    expect(await screen.findByRole("heading", { name: /Confirme seu e-mail/i })).toBeTruthy();

    const codeInput = screen.getByLabelText(/Código de verificação/i);
    await userEvent.type(codeInput, "123456");
    await userEvent.click(screen.getByRole("button", { name: /Confirmar e entrar/i }));

    await waitFor(() =>
      expect(mockVerifyEmail).toHaveBeenCalledWith("usuario@suitee.com.br", "123456", "SenhaForte1!"),
    );
    expect(mockNavigate).toHaveBeenCalledWith("/");
  });

  it("exibe guia de critérios da senha apenas no cadastro e não no formulário de login", async () => {
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: /Bem-vindo de volta/i })).toBeTruthy();
    expect(screen.queryByText("Pelo menos 8 caracteres")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Cadastre-se/i }));
    const signupEmailInput = await screen.findByPlaceholderText("nome@suaimobiliaria.com.br");
    await userEvent.type(signupEmailInput, "novo@suitee.com.br");
    await userEvent.type(screen.getByPlaceholderText("(00) 00000-0000"), "88999998888");
    await userEvent.click(screen.getByRole("button", { name: /Continuar/i }));

    const firstNameInput = await screen.findByLabelText(/^Nome$/i);
    await userEvent.type(firstNameInput, "Maria");
    await userEvent.type(screen.getByLabelText(/^Sobrenome$/i), "Souza");
    await userEvent.click(screen.getByRole("button", { name: /Continuar/i }));

    expect(await screen.findByText("Pelo menos 8 caracteres")).toBeTruthy();
  });
});
