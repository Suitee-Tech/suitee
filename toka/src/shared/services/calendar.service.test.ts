import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./api", () => ({ default: { get: vi.fn() } }));
import api from "./api";
import { calendarService } from "./calendar.service";
function raw(index: number) { return { id: `appointment-${index}`, title: "Visita", date: "2099-10-20", time: "14:00", end_time: "15:30", type: "Visita", client: "Lucas", status: "Pendente", lead_id: "lead", agent_id: "broker", customer_account_id: "client", deal_id: "deal" }; }
describe("calendarService portal visit listing", () => {
  beforeEach(() => vi.mocked(api.get).mockReset());
  it("loads requests beyond the first page and preserves their portal identity", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { data: Array.from({ length: 100 }, (_, i) => raw(i)), meta: { total: 120 } } });
    vi.mocked(api.get).mockResolvedValueOnce({ data: { data: Array.from({ length: 20 }, (_, i) => raw(i + 100)), meta: { total: 120 } } });
    const result = await calendarService.getAll({ agentId: "broker" });
    expect(result.data).toHaveLength(120);
    expect(result.data[119]).toMatchObject({ id: "appointment-119", customerAccountId: "client", requestedByClient: true, dealId: "deal", endTime: "15:30" });
    expect(api.get).toHaveBeenLastCalledWith("/appointments", { params: { agent_id: "broker", limit: 100, offset: 100 } });
  });
  it("surfaces incomplete paging instead of silently dropping visits", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [raw(1)], meta: { total: 3 } } });
    await expect(calendarService.getAll()).rejects.toThrow("lista incompleta");
  });
});
