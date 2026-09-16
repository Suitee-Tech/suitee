import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarProvider, useCalendarContext } from "./CalendarContext";
import { calendarService, type ApiAppointment } from "../services/calendar.service";
vi.mock("../services/calendar.service", () => ({ calendarService: { getAll: vi.fn(), update: vi.fn() } }));
vi.mock("../hooks/useDataChangeRefresh", () => ({ useDataChangeRefresh: () => undefined }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const empty: any[] = [];
let calendar: ReturnType<typeof useCalendarContext>;
function Harness() { calendar = useCalendarContext(); return <div>{calendar.appointments.map((a) => <p key={a.id}>{a.status}</p>)}{calendar.error && <p role="alert">{calendar.error}</p>}</div>; }
function page() { return <CalendarProvider isAuthenticated companyId="agency" permissionsLoading={false} agents={empty} properties={empty} leads={empty} setLeads={vi.fn()}><Harness /></CalendarProvider>; }
const appointment: ApiAppointment = { id: "visit", title: "Visita", type: "Visita", client: "Lucas", date: "2099-10-20", time: "14:00", endTime: "15:30", status: "Pendente", requestedByClient: true, customerAccountId: "client" };
describe("CalendarContext mutation results", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(calendarService.getAll).mockResolvedValue({ data: [appointment], meta: {} }); vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  it("waits for the API and returns the saved appointment", async () => {
    render(page());
    await screen.findByText("Pendente");
    let resolve!: (value: any) => void;
    vi.mocked(calendarService.update).mockReturnValue(new Promise((done) => { resolve = done; }));
    let result: unknown;
    let pending!: Promise<unknown>;
    act(() => { pending = calendar.updateAppointment("visit", { status: "Confirmado" }); void pending.then((value) => { result = value; }); });
    expect(result).toBeUndefined();
    await act(async () => { resolve({ data: { ...appointment, status: "Confirmado" } }); await pending; });
    expect(result).toMatchObject({ id: "visit", status: "Confirmado", requestedByClient: true });
  });
  it("returns failure and rolls back optimistic status even when rereading also fails", async () => {
    render(page());
    await screen.findByText("Pendente");
    vi.mocked(calendarService.update).mockRejectedValue({ response: { status: 409 } });
    vi.mocked(calendarService.getAll).mockRejectedValue(new Error("offline"));
    let result: unknown;
    await act(async () => { result = await calendar.updateAppointment("visit", { status: "Confirmado" }); });
    expect(result).toBeNull();
    await waitFor(() => expect(screen.getByText("Pendente")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
