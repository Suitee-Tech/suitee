import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AdminMobileBottomNav, shouldHideAdminMobileNav } from "./AdminMobileBottomNav";

describe("shouldHideAdminMobileNav", () => {
  it("hides bottom navigation on chat, AI, and lead detail routes", () => {
    expect(shouldHideAdminMobileNav("/mensagens")).toBe(true);
    expect(shouldHideAdminMobileNav("/mensagens/chan-1")).toBe(true);
    expect(shouldHideAdminMobileNav("/inteligencia")).toBe(true);
    expect(shouldHideAdminMobileNav("/leads/lead-123")).toBe(true);
  });

  it("keeps bottom navigation visible on main workspace routes", () => {
    expect(shouldHideAdminMobileNav("/")).toBe(false);
    expect(shouldHideAdminMobileNav("/leads")).toBe(false);
    expect(shouldHideAdminMobileNav("/imoveis")).toBe(false);
    expect(shouldHideAdminMobileNav("/esteira")).toBe(false);
  });
});

describe("AdminMobileBottomNav", () => {
  it("filters tabs and quick actions by permission", () => {
    const allowed = new Set(["leads:read", "leads:write"]);
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AdminMobileBottomNav can={(perm) => allowed.has(perm)} />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Hoje" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Leads" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Imóveis" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Negócios" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Criar novo registro" }));
    expect(screen.getByRole("button", { name: /Novo Lead/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Novo Negócio/i })).toBeNull();
  });

  it("renders null when route hides the mobile nav", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/leads/abc-123"]}>
        <AdminMobileBottomNav can={() => true} />
      </MemoryRouter>,
    );
    expect(container.innerHTML).toBe("");
  });
});
