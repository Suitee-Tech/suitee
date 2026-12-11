import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Lead } from "../data";
import { AddPartyDialog } from "./AddPartyDialog";

vi.mock("../services/lead.service", () => ({
  leadService: {
    getAll: vi.fn().mockResolvedValue({ data: [] }),
  },
}));

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

describe("AddPartyDialog provenance forwarding", () => {
  it("forwards website lead_source and flags only operator-entered fields in manual_fields", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const leads: Lead[] = [
      {
        id: "lead-site-1",
        name: "Mariana Site",
        email: "mariana@site.test",
        phone: "11988887777",
        property: "Casa Jardins",
        budget: 900000,
        status: "Novo",
        date: "2026-12-10",
        source: "Site",
      },
    ];

    render(
      <AddPartyDialog
        open
        onOpenChange={vi.fn()}
        dealType="SALE"
        leads={leads}
        onAdd={onAdd}
      />,
    );

    await user.click(screen.getByText(/Buscar lead por nome ou email/i));
    await user.click(screen.getByText("Mariana Site"));

    const docInput = screen.getByLabelText("Documento (CPF/CNPJ)");
    await user.type(docInput, "68420573108");

    await user.click(screen.getByRole("button", { name: "Adicionar" }));

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        lead_id: "lead-site-1",
        lead_source: "WEBSITE",
        manual_fields: ["document"],
        name: "Mariana Site",
        email: "mariana@site.test",
        document: "68420573108",
      }),
    );
  });
});
