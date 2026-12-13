import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Company } from "../services/auth.service";
import { CompanySwitcherMenu, resolvePostSwitchRoute } from "./CompanySwitcherMenu";

const toastMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: toastMocks,
}));

function makeCompany(overrides: Partial<Company> & { id: string; name: string }): Company {
  return {
    tax_id: "12345678000190",
    email: `${overrides.id}@imobiliaria.test`,
    type: "imobiliaria",
    is_active: true,
    profile: "member",
    ...overrides,
  };
}

describe("resolvePostSwitchRoute", () => {
  it("mantém rotas gerais e normaliza rotas de detalhe para suas listagens", () => {
    expect(resolvePostSwitchRoute("/")).toBeNull();
    expect(resolvePostSwitchRoute("/leads")).toBeNull();
    expect(resolvePostSwitchRoute("/financeiro/cobrancas")).toBeNull();
    expect(resolvePostSwitchRoute("/mensagens")).toBeNull();

    expect(resolvePostSwitchRoute("/leads/lead-123")).toBe("/leads");
    expect(resolvePostSwitchRoute("/imoveis/prop-456")).toBe("/imoveis");
    expect(resolvePostSwitchRoute("/contratos/ctr-1")).toBe("/contratos");
    expect(resolvePostSwitchRoute("/locacao/rent-2")).toBe("/locacao");
    expect(resolvePostSwitchRoute("/esteira/deals/deal-9")).toBe("/esteira");
    expect(resolvePostSwitchRoute("/mensagens/ch-9")).toBe("/mensagens");
    expect(resolvePostSwitchRoute("/mensagens", "?channel=ch-9")).toBe("/mensagens");
  });
});

describe("CompanySwitcherMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exibe apenas a logo estática quando há zero, uma ou empresas duplicadas com mesmo ID", () => {
    const { rerender } = render(
      <CompanySwitcherMenu
        companies={[makeCompany({ id: "c1", name: "Imobiliária Alpha" })]}
        currentCompanyId="c1"
      />,
    );

    expect(screen.queryByTestId("company-logo-switcher")).not.toBeInTheDocument();
    expect(screen.getByAltText("Logo de Imobiliária Alpha")).toBeInTheDocument();

    rerender(
      <CompanySwitcherMenu
        companies={[
          makeCompany({ id: "c1", name: "Imobiliária Alpha" }),
          makeCompany({ id: "c1", name: "Imobiliária Alpha" }),
        ]}
        currentCompanyId="c1"
      />,
    );
    expect(screen.queryByTestId("company-logo-switcher")).not.toBeInTheDocument();
  });

  it("abre menu acessível pela logo, lista empresas deduplicadas e troca para outra empresa", async () => {
    const user = userEvent.setup();
    const onSelectCompany = vi.fn().mockResolvedValue(undefined);
    const onNavigateManage = vi.fn();

    render(
      <CompanySwitcherMenu
        companies={[
          makeCompany({ id: "c1", name: "Imobiliária Alpha", profile: "owner", tax_id: "11222333000181" }),
          makeCompany({ id: "c2", name: "Filial Beta", profile: "admin", tax_id: "99888777000166" }),
          makeCompany({ id: "c2", name: "Filial Beta", profile: "admin", tax_id: "99888777000166" }),
        ]}
        currentCompanyId="c1"
        onSelectCompany={onSelectCompany}
        onNavigateManage={onNavigateManage}
      />,
    );

    const trigger = screen.getByTestId("company-logo-switcher");
    expect(trigger).toHaveAttribute("aria-label", "Trocar empresa — atual: Imobiliária Alpha");
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");

    await user.click(trigger);

    const items = await screen.findAllByRole("menuitem");
    expect(items).toHaveLength(3); // 2 empresas + Gerenciar empresas
    expect(screen.getByText("Atual")).toBeInTheDocument();
    expect(screen.getByText(/Proprietário · 11\.222\.333\/0001-81/)).toBeInTheDocument();
    expect(screen.getByText(/Administrador · 99\.888\.777\/0001-66/)).toBeInTheDocument();

    // Clicar na empresa já ativa apenas fecha sem chamar onSelectCompany
    await user.click(items[0]);
    expect(onSelectCompany).not.toHaveBeenCalled();

    // Reabre e troca para Filial Beta
    await user.click(trigger);
    await user.click(await screen.findByText("Filial Beta"));

    await waitFor(() => {
      expect(onSelectCompany).toHaveBeenCalledWith("c2");
    });
    expect(toastMocks.success).toHaveBeenCalledWith("Empresa alterada para Filial Beta.");
  });

  it("exibe feedback de erro se a troca de empresa falhar", async () => {
    const user = userEvent.setup();
    const onSelectCompany = vi.fn().mockRejectedValue(new Error("network"));

    render(
      <CompanySwitcherMenu
        companies={[
          makeCompany({ id: "c1", name: "Imobiliária Alpha" }),
          makeCompany({ id: "c2", name: "Filial Beta" }),
        ]}
        currentCompanyId="c1"
        onSelectCompany={onSelectCompany}
      />,
    );

    await user.click(screen.getByTestId("company-logo-switcher"));
    await user.click(await screen.findByText("Filial Beta"));

    await waitFor(() => {
      expect(toastMocks.error).toHaveBeenCalledWith("Não foi possível trocar de empresa.");
    });
  });

  it("suporta variante icon para sidebar recolhida e aciona gerenciamento de empresas", async () => {
    const user = userEvent.setup();
    const onNavigateManage = vi.fn();

    render(
      <CompanySwitcherMenu
        variant="icon"
        companies={[
          makeCompany({ id: "c1", name: "Alpha" }),
          makeCompany({ id: "c2", name: "Beta" }),
        ]}
        currentCompanyId="c1"
        onSelectCompany={vi.fn()}
        onNavigateManage={onNavigateManage}
        manageLabel="Ver todas as empresas"
      />,
    );

    await user.click(screen.getByTestId("company-footer-switcher"));
    await user.click(await screen.findByText("Ver todas as empresas"));
    expect(onNavigateManage).toHaveBeenCalledTimes(1);
  });

  it("permite navegação completa por teclado (Tab, Enter/ArrowDown e Escape retornando foco ao trigger)", async () => {
    const user = userEvent.setup();
    const onSelectCompany = vi.fn().mockResolvedValue(undefined);

    render(
      <CompanySwitcherMenu
        companies={[
          makeCompany({ id: "c1", name: "Imobiliária Alpha" }),
          makeCompany({ id: "c2", name: "Filial Beta" }),
        ]}
        currentCompanyId="c1"
        onSelectCompany={onSelectCompany}
      />,
    );

    const trigger = screen.getByTestId("company-logo-switcher");
    await user.tab();
    expect(trigger).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(await screen.findByRole("menu")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");

    await waitFor(() => {
      expect(onSelectCompany).toHaveBeenCalledWith("c2");
    });
  });
});
