import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PortalVisitActions } from "./PortalVisitActions";
import type { PortalOverviewLead } from "../services/portal.service";
import { visitStatusClass } from "../pages/portalVisitPresentation";
const lead: PortalOverviewLead = { id: "lead", name: "Cliente", has_preferences: true, matched_properties: [], recommended_property_id: "property", recommended_property: { id: "property", title: "Apartamento Jardim" }, visit_request: { property_id: "property", date: "2099-10-20", time: "14:00", end_time: "15:00", status: "Confirmado" } };
function setup(status = "Confirmado", onCancel = vi.fn().mockResolvedValue(undefined)) {
  const current = { ...lead, visit_request: { ...lead.visit_request, status } };
  render(<PortalVisitActions lead={current} cancelLoading={false} onReschedule={vi.fn()} onCancel={onCancel} />);
  return onCancel;
}
describe("portal visit actions", () => {
  it("requires contextual confirmation before cancelling a confirmed visit", async () => {
    const user = userEvent.setup();
    const cancel = setup();
    await user.click(screen.getByRole("button", { name: "Cancelar visita" }));
    expect(cancel).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Apartamento Jardim");
    expect(dialog).toHaveTextContent("20/10/2099 · 14:00–15:00");
    await user.click(screen.getByRole("button", { name: "Manter visita" }));
    expect(cancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancelar visita" }));
    await user.click(screen.getAllByRole("button", { name: "Cancelar visita" }).pop()!);
    await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
  });
  it("names pending cancellation as a request", async () => {
    const user = userEvent.setup();
    const cancel = setup("Aguardando");
    await user.click(screen.getByRole("button", { name: "Cancelar solicitação" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
  it("keeps confirmation open when cancellation fails", async () => {
    const user = userEvent.setup();
    setup("Confirmado", vi.fn().mockRejectedValue(new Error("offline")));
    await user.click(screen.getByRole("button", { name: "Cancelar visita" }));
    await user.click(screen.getAllByRole("button", { name: "Cancelar visita" }).pop()!);
    await waitFor(() => expect(screen.getByRole("button", { name: "Manter visita" })).not.toBeDisabled());
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
  it("distinguishes pending, confirmed and cancelled status styles", () => {
    const styles = ["Aguardando", "Confirmado", "Cancelado"].map((status) => visitStatusClass({ status }));
    expect(new Set(styles).size).toBe(3);
  });
});
