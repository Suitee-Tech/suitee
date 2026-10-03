import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Subscription } from "./Subscription";
import { safeSubscriptionURL, type SubscriptionSnapshot } from "../services/platformSubscription.service";

const mocks = vi.hoisted(() => ({ get: vi.fn(), select: vi.fn(), cancel: vi.fn(), canManage: true, tenant: "tenant-a" }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { current_company_id: mocks.tenant } }) }));
vi.mock("../permissions/usePermission", () => ({ usePermission: () => mocks.canManage }));
vi.mock("../services/platformSubscription.service", async importOriginal => ({ ...await importOriginal<object>(), platformSubscriptionService: mocks }));
const starter = { tier: "starter", name: "Starter", amount_cents: 49700, cycle: "MONTHLY" as const, description: "Plano inicial", limits: { leads: 200, properties: 500, users: 5 }, contact_only: false };
const snapshot = (): SubscriptionSnapshot => ({ subscription: { status: "NONE", plan: null, dev_mode: true }, plans: [starter, { ...starter, cycle: "ANNUALLY", amount_cents: 477120 }], payments: [], usage: { leads: 0, properties: 0, users: 0 }, enabled: true, dev_mode: true });

describe("Assinatura e pagamento", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.canManage = true; mocks.tenant = "tenant-a"; mocks.get.mockResolvedValue(snapshot()); });
  it("loads real state and shows the full annual charge", async () => {
    render(<Subscription />);
    expect(await screen.findByText("Plano Atual: Nenhum")).toBeInTheDocument();
    expect(screen.getByText("Nenhum pagamento confirmado.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Anual/ }));
    expect(screen.getByText("R$ 4.771,20")).toBeInTheDocument();
    expect(screen.queryByText(/4092/)).not.toBeInTheDocument();
  });
  it("requires confirmation and displays scheduled changes without activating them", async () => {
    mocks.get.mockResolvedValue({ ...snapshot(), subscription: { status: "ACTIVE", subscription_id: "subs_a", plan: starter, paid_through: "2027-01-01" } });
    mocks.select.mockResolvedValue({ status: "ACTIVE", plan: starter, pending_change: { id: "subu_a", plan: { ...starter, cycle: "ANNUALLY" } } });
    render(<Subscription />); await screen.findByText("Plano Atual: Starter");
    fireEvent.click(screen.getByRole("button", { name: /Anual/ }));
    fireEvent.click(screen.getByRole("button", { name: "Alterar na renovação" }));
    expect(mocks.select).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("a partir da próxima renovação");
    fireEvent.click(screen.getByRole("button", { name: "Agendar alteração" }));
    await waitFor(() => expect(mocks.select).toHaveBeenCalledWith("starter", "ANNUALLY"));
    expect(await screen.findByText(/Alteração agendada/)).toBeInTheDocument();
  });
  it("keeps checkout and cancellation controls out of read-only profiles", async () => {
    mocks.canManage = false;
    mocks.get.mockResolvedValue({ ...snapshot(), subscription: { status: "PENDING", plan: null, checkout: { id: "bill_a", url: "https://app.abacatepay.com/pay/bill_a", plan: starter } } });
    render(<Subscription />); await screen.findByText("Aguardando pagamento");
    expect(screen.queryByRole("button", { name: /Assinar|Encerrar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Continuar pagamento/ })).not.toBeInTheDocument();
  });
  it("renders visible errors and retries instead of fictitious invoices", async () => {
    mocks.get.mockRejectedValueOnce(new Error("offline"));
    render(<Subscription />); expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível consultar");
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByText("Nenhum pagamento confirmado.")).toBeInTheDocument();
  });
  it("ignores responses from the previous company", async () => {
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    mocks.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<Subscription />);
    mocks.tenant = "tenant-b"; view.rerender(<Subscription />);
    await screen.findByText("Plano Atual: Nenhum");
    finish({ ...snapshot(), subscription: { status: "ACTIVE", dev_mode: true, plan: { ...starter, name: "Previous company" } } });
    await waitFor(() => expect(screen.queryByText(/Previous company/)).not.toBeInTheDocument());
  });
  it("rejects unsafe checkout and receipt URLs", () => {
    for (const value of ["javascript:alert(1)", "https://evil.test", "https://app.abacatepay.com.evil.test/pay", "https://user:pass@app.abacatepay.com/pay"]) expect(safeSubscriptionURL(value)).toBeNull();
    expect(safeSubscriptionURL("https://app.abacatepay.com/pay/test")).toBe("https://app.abacatepay.com/pay/test");
  });
});
