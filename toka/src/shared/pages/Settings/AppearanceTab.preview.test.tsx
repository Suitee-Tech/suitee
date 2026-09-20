import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppearanceTab } from "./AppearanceTab";
import { resolveLoginBanner } from "../../loginBanners";

// Prévia da imagem da tela de login (Configurações > Aparência).
//
// Contexto do defeito: o upload gravava a URL no storage e o "Salvar" devolvia
// 400 porque a validação do backend montava a allowlist de hosts com
// `SUPABASE_URL` (host interno do container) enquanto a URL gravada usava o host
// público. Ao investigar, a tela também não mostrava a imagem enviada em lugar
// nenhum — o usuário só descobria o resultado depois de sair e abrir o login.
//
// Contrato novo: a aba mostra uma prévia que usa a MESMA resolução da tela de
// login (`resolveLoginBanner`), então o que se vê aqui é o que a equipe verá.
const getAppearance = vi.fn();

vi.mock("../../services/settings.service", () => ({
  settingsService: {
    getAppearance: (...args: unknown[]) => getAppearance(...args),
    updateAppearance: vi.fn().mockResolvedValue(undefined),
    uploadLoginBanner: vi.fn().mockResolvedValue({ banner_url: "https://cdn.exemplo.com/novo.webp" }),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const baseAppearance = {
  tenant_id: "tenant-1",
  primaryColor: "#2563EB",
  accentColor: "#10B981",
  sidebarStyle: "default" as const,
  theme: "light" as const,
  showLogoLogin: true,
  darkModeEnabled: true,
  customDomain: "",
  domainVerified: false,
  loginTagline: "Sua plataforma imobiliaria",
  loginSubtitle: "Gestao completa",
  loginBannerPreset: "equipe",
  loginBannerUrl: "",
  emailFooter: "",
  fontFamily: "Inter",
};

describe("AppearanceTab — prévia da imagem de login", () => {
  it("mostra a imagem enviada na prévia", async () => {
    const uploaded = "https://cdn.exemplo.com/toca-logos/banner.webp";
    getAppearance.mockResolvedValue({ ...baseAppearance, loginBannerUrl: uploaded });

    render(<AppearanceTab onChange={() => {}} />);

    const preview = await screen.findByTestId("login-banner-preview");
    expect(preview).toHaveAttribute("src", uploaded);
    // A imagem própria tem precedência sobre o preset selecionado.
    expect(screen.getByText(/Imagem enviada pela imobiliaria/i)).toBeInTheDocument();
  });

  it("mostra o preset quando não há imagem enviada", async () => {
    getAppearance.mockResolvedValue({ ...baseAppearance, loginBannerPreset: "trm", loginBannerUrl: "" });

    render(<AppearanceTab onChange={() => {}} />);

    const preview = await screen.findByTestId("login-banner-preview");
    // Mesma resolução da tela de login: se as duas divergirem, a prévia mente.
    expect(preview).toHaveAttribute("src", resolveLoginBanner("trm", ""));
    expect(preview.getAttribute("src")).toBeTruthy();
  });

  it("avisa quando a imagem não carrega, em vez de mostrar um painel vazio", async () => {
    getAppearance.mockResolvedValue({ ...baseAppearance, loginBannerUrl: "https://cdn.exemplo.com/sumiu.webp" });

    render(<AppearanceTab onChange={() => {}} />);

    const preview = await screen.findByTestId("login-banner-preview");
    fireEvent.error(preview);

    await waitFor(() => {
      expect(screen.getByText(/Nao foi possivel carregar esta imagem/i)).toBeInTheDocument();
    });
    expect(screen.queryByTestId("login-banner-preview")).toBeNull();
  });
});
