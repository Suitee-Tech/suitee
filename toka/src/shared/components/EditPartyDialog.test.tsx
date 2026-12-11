import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PartyDTO } from "../services/deal.service";
import { TooltipProvider } from "../ui/tooltip";
import { EditPartyDialog } from "./EditPartyDialog";

function makeParty(): PartyDTO {
  return {
    id: "party-1",
    name: "Amaranta Juvenil",
    email: "amaranta@gmail.com",
    phone: "11928384433",
    document: "68420573108",
    birth_date: "2024-05-12",
    role: "buyer",
    is_primary: true,
    created_at: "2026-12-10T10:00:00Z",
    updated_at: "2026-12-10T10:00:00Z",
    field_provenance: {
      name: { source: "ai", confidence: 0.95, updated_at: "2026-12-10T10:00:00Z" },
      phone: { source: "website", updated_at: "2026-12-10T10:00:00Z" },
      document: { source: "client", updated_at: "2026-12-10T10:00:00Z" },
    },
  };
}

describe("EditPartyDialog", () => {
  it("displays distinct provenance badges and submits only actually modified fields", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <TooltipProvider>
        <EditPartyDialog open onOpenChange={vi.fn()} party={makeParty()} onSave={onSave} />
      </TooltipProvider>,
    );

    expect(screen.getByText("Site")).toBeInTheDocument();
    expect(screen.getByText("Portal")).toBeInTheDocument();
    expect(screen.getByText("IA 95%")).toBeInTheDocument();

    const emailInput = screen.getByLabelText("Email");
    await user.clear(emailInput);
    await user.type(emailInput, "amaranta.atualizado@gmail.com");

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      email: "amaranta.atualizado@gmail.com",
    });
  });
});
