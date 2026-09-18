import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Appointment } from "../data";
import { Calendar } from "./Calendar";
const mocks = vi.hoisted(() => ({ appointments: [] as Appointment[], isLoading: false, error: null as string | null, add: vi.fn(), update: vi.fn(), remove: vi.fn(), refresh: vi.fn(), success: vi.fn(), toastError: vi.fn() }));
vi.mock("../context/CalendarContext", () => ({ useCalendarContext: () => ({ appointments: mocks.appointments, isLoading: mocks.isLoading, error: mocks.error, addAppointment: mocks.add, updateAppointment: mocks.update, deleteAppointment: mocks.remove, refreshAppointments: mocks.refresh }) }));
vi.mock("../context/AgentsContext", () => ({ useAgentsContext: () => ({ agents: [] }) }));
vi.mock("../context/PropertiesContext", () => ({ usePropertiesContext: () => ({ properties: [] }) }));
vi.mock("../context/LeadsContext", () => ({ useLeadsContext: () => ({ leads: [] }) }));
vi.mock("../hooks/useEsteiraDeals", () => ({ useEsteiraDeals: () => ({ deals: [] }) }));
vi.mock("../context/ViewPreferencesContext", () => ({ useViewPreferences: () => [{ viewMode: "lista" }, vi.fn()] }));
vi.mock("../components/ExpandableSidePanel", () => ({ ExpandableSidePanel: ({ open, children }: any) => open ? <div>{children}</div> : null }));
vi.mock("../services/property.service", () => ({ propertyService: { getById: vi.fn().mockResolvedValue({ data: null }) } }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.toastError } }));
const visit: Appointment = { id: "portal-visit", title: "Visita solicitada · Lucas", client: "Lucas", type: "Visita", date: "2099-10-20", time: "14:00", endTime: "15:30", location: "Imóvel", status: "Pendente", priority: "Media", requestedByClient: true, customerAccountId: "client", leadId: "lead", agentId: "broker", createdAt: "2026-09-16" };
function page() { return <MemoryRouter initialEntries={["/agenda?compromisso=portal-visit"]}><Calendar /></MemoryRouter>; }
describe("Agenda integration with portal visits", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.appointments = [visit]; mocks.isLoading = false; mocks.error = null; mocks.refresh.mockResolvedValue(undefined); });
  afterEach(cleanup);
  it("waits for loading before opening a notification and saves the existing appointment", async () => {
    mocks.appointments = []; mocks.isLoading = true;
    const view = render(page());
    expect(mocks.toastError).not.toHaveBeenCalled();
    mocks.appointments = [visit]; mocks.isLoading = false;
    view.rerender(page());
    expect(await screen.findByDisplayValue(visit.title)).toBeInTheDocument();
    mocks.update.mockResolvedValue({ ...visit, time: "16:00", endTime: "17:00" });
    fireEvent.change(screen.getByDisplayValue("14:00"), { target: { value: "16:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("portal-visit", expect.objectContaining({ time: "16:00" })));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument());
    expect(mocks.add).not.toHaveBeenCalled();
  });
  it("keeps editing open and does not report success when saving fails", async () => {
    mocks.update.mockResolvedValue(null);
    render(page());
    const title = await screen.findByDisplayValue(visit.title);
    fireEvent.change(title, { target: { value: "Título que deve ser preservado" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled());
    expect(screen.getByDisplayValue("Título que deve ser preservado")).toBeInTheDocument();
    expect(mocks.success).not.toHaveBeenCalled();
  });
  it("lets the agency confirm a pending portal visit directly from its details", async () => {
    mocks.update.mockResolvedValue({ ...visit, status: "Confirmado" });
    render(<MemoryRouter><Calendar /></MemoryRouter>);
    expect(screen.getByText("Solicitações de visita do portal (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver solicitação de Lucas" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar visita" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("portal-visit", { status: "Confirmado" }));
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
