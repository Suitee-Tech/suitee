import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { FinanceAreaNav } from "./FinanceAreaNav";

describe("FinanceAreaNav", () => {
  it("exibe apenas os 6 pilares na barra principal e marca o pilar + subárea atuais", () => {
    render(
      <MemoryRouter initialEntries={["/financeiro/cobrancas"]}>
        <FinanceAreaNav />
      </MemoryRouter>,
    );

    const primary = screen.getByRole("navigation", { name: "Áreas do financeiro" });
    expect(within(primary).getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Visão Geral",
      "Receber",
      "Pagar",
      "Comissões",
      "Inadimplência",
      "Fiscal",
    ]);
    expect(within(primary).getByRole("link", { name: "Receber" })).toHaveAttribute("aria-current", "true");
    expect(within(primary).getByRole("link", { name: "Visão Geral" })).not.toHaveAttribute("aria-current");

    const sub = screen.getByRole("navigation", { name: "Subáreas de Receber" });
    expect(within(sub).getByRole("link", { name: "Recebimentos" })).toHaveAttribute("aria-current", "page");
    expect(within(sub).getByRole("link", { name: "Contas & encargos" })).toHaveAttribute("href", "/financeiro/contas");
  });

  it("mantém a listagem simples dentro de Ordens de pagamento (pilar Pagar)", () => {
    render(
      <MemoryRouter initialEntries={["/financeiro/payouts-lista"]}>
        <FinanceAreaNav />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Pagar" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("link", { name: "Ordens de pagamento" })).toHaveAttribute("aria-current", "page");
  });

  it("trata a régua como um subfluxo de Recebimentos (pilar Receber)", () => {
    render(
      <MemoryRouter initialEntries={["/financeiro/regua"]}>
        <FinanceAreaNav />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Receber" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("link", { name: "Recebimentos" })).toHaveAttribute("aria-current", "page");
  });

  it("expõe Impostos retidos como subárea de Fiscal", () => {
    render(
      <MemoryRouter initialEntries={["/financeiro/impostos"]}>
        <FinanceAreaNav />
      </MemoryRouter>,
    );

    const tab = screen.getByRole("link", { name: "Impostos retidos" });
    expect(tab).toHaveAttribute("href", "/financeiro/impostos");
    expect(tab).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("navigation", { name: "Subáreas de Fiscal" })).toBeInTheDocument();
  });

  it("expõe Adiantamentos como subárea de Comissões", () => {
    render(
      <MemoryRouter initialEntries={["/financeiro/adiantamentos"]}>
        <FinanceAreaNav />
      </MemoryRouter>,
    );

    const tab = screen.getByRole("link", { name: "Adiantamentos" });
    expect(tab).toHaveAttribute("href", "/financeiro/adiantamentos");
    expect(tab).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("navigation", { name: "Subáreas de Comissões" })).toBeInTheDocument();
  });

  it("agrupa Painel, Lançamentos e Conferência em Visão Geral", () => {
    render(
      <MemoryRouter initialEntries={["/financeiro/lancamentos"]}>
        <FinanceAreaNav />
      </MemoryRouter>,
    );

    const sub = screen.getByRole("navigation", { name: "Subáreas de Visão Geral" });
    expect(within(sub).getByRole("link", { name: "Painel" })).toHaveAttribute("href", "/financeiro");
    expect(within(sub).getByRole("link", { name: "Lançamentos" })).toHaveAttribute("aria-current", "page");
    expect(within(sub).getByRole("link", { name: "Conferência" })).toHaveAttribute("href", "/financeiro/conciliacao");
  });

  it("marca Inadimplência como página única sem segunda barra de subáreas", () => {
    render(
      <MemoryRouter initialEntries={["/inadimplencia"]}>
        <FinanceAreaNav />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Inadimplência" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("navigation", { name: /Subáreas de/ })).not.toBeInTheDocument();
  });

  it("não falha quando montado fora de um Router", () => {
    const { container } = render(<FinanceAreaNav />);
    expect(container).toBeEmptyDOMElement();
  });
});
