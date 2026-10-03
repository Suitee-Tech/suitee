import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Subscription } from "./Subscription";
import { safeSubscriptionURL, type SubscriptionSnapshot } from "../services/platformSubscription.service";

const mocks = vi.hoisted(() => ({ get: vi.fn(), select: vi.fn(), cancel: vi.fn(), canManage: true, tenant: "tenant-a" }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { current_company_id: mocks.tenant } }) }));
vi.mock("../permissions/usePermission", () => ({ usePermission: () => mocks.canManage }));
vi.mock("../services/platformSubscription.service", async importOriginal => ({ ...await importOriginal<object>(), platformSubscriptionService: mocks }));

const highlights = ["Leads e imóveis sem planilha paralela", "Contratos, locação e financeiro no mesmo lugar"];
const starter = {
  tier: "starter", name: "Starter", amount_cents: 49700, cycle: "MONTHLY" as const,
  description: "Para organizar a operação.", limits: { leads: 200, properties: 500, users: 5 }, contact_only: false, trial_days: 15, highlights,
};
const pro = { ...starter, tier: "pro", name: "Pro", amount_cents: 229700, limits: { leads: 1000, properties: 3000, users: 20 }, highlights: ["Tudo do Starter, com limites 5x maiores"] };
const enterprise = { ...starter, tier: "enterprise", name: "Enterprise", cycle: "MONTHLY" as const, contact_only: true, amount_cents: 0, highlights: undefined, limits: { leads: 0, properties: 0, users: 0 } };
const catalog = [starter, { ...starter, cycle: "ANNUALLY" as const, amount_cents: 477120 }, pro, { ...pro, cycle: "ANNUALLY" as const, amount_cents: 2205120 }, enterprise];

const snapshot = (over: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot => ({
  subscription: { status: "NONE", plan: null, dev_mode: true },
  plans: catalog, payments: [], usage: { leads: 0, properties: 0, users: 0 }, enabled: true, dev_mode: true, ...over,
});
const active = (plan = starter, usage = { leads: 10, properties: 3, users: 2 }) => snapshot({
  subscription: { status: "ACTIVE", plan, subscription_id: "subs_a", paid_through: "2027-01-01T12:00:00Z", dev_mode: true }, usage,
});

describe("Assinatura e pagamento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.canManage = true;
    mocks.tenant = "tenant-a";
    window.history.replaceState({}, "", "/assinatura");
    mocks.get.mockResolvedValue(snapshot());
  });

  it("carrega o estado real e mostra a cobrança anual completa", async () => {
    render(<Subscription />);
    expect(await screen.findByText("Plano Atual: Nenhum")).toBeInTheDocument();
    expect(screen.getByText("Nenhum pagamento confirmado.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Anual/ }));
    expect(screen.getByText("R$ 4.771,20")).toBeInTheDocument();
    expect(screen.queryByText(/4092/)).not.toBeInTheDocument();
  });

  it("oferece teste grátis sem citar o provedor no convite para assinar", async () => {
    render(<Subscription />);
    await screen.findByText("Plano Atual: Nenhum");
    const card = screen.getByLabelText("Plano Starter");
    expect(within(card).getByRole("button", { name: "Começar 15 dias grátis" })).toBeInTheDocument();
    expect(within(card).getByText("15 dias grátis")).toBeInTheDocument();
  });

  it("exige confirmação e agenda alterações sem ativá-las", async () => {
    mocks.get.mockResolvedValue(active());
    mocks.select.mockResolvedValue({ status: "ACTIVE", plan: starter, pending_change: { id: "subu_a", plan: { ...starter, cycle: "ANNUALLY" }, requested_at: "2026-10-03T00:00:00Z" } });
    render(<Subscription />);
    await screen.findByText("Plano Atual: Starter");
    fireEvent.click(screen.getByRole("button", { name: /Anual/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mudar para Starter" }));
    expect(mocks.select).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("a partir da próxima renovação");
    fireEvent.click(within(dialog).getByRole("button", { name: "Agendar alteração" }));
    await waitFor(() => expect(mocks.select).toHaveBeenCalledWith("starter", "ANNUALLY"));
    expect(await screen.findByText(/Alteração agendada para Starter/)).toBeInTheDocument();
  });

  it("destaca o plano testado e a primeira cobrança durante o período de teste", async () => {
    const trialEnd = new Date(Date.now() + 12 * 86_400_000).toISOString();
    mocks.get.mockResolvedValue(snapshot({
      subscription: { status: "TRIALING", plan: starter, subscription_id: "subs_t", trial_ends_at: trialEnd, dev_mode: true },
      usage: { leads: 10, properties: 3, users: 2 },
    }));
    render(<Subscription />);
    expect(await screen.findByText(/Período de teste: 12 dias restantes/)).toBeInTheDocument();
    expect(screen.getByText(/Primeira cobrança em/)).toBeInTheDocument();
    expect(screen.getAllByText("Período de teste").length).toBeGreaterThan(0);
    expect(screen.getByText(/seu período de teste está em andamento/)).toBeInTheDocument();
  });

  it("conta os dias de teste em dias de calendário", async () => {
    const end = new Date();
    end.setDate(end.getDate() + 15);
    end.setHours(23, 59, 59, 999);
    mocks.get.mockResolvedValue(snapshot({
      subscription: { status: "TRIALING", plan: starter, subscription_id: "subs_t", trial_ends_at: end.toISOString(), dev_mode: true },
    }));
    render(<Subscription />);
    // Fifteen days from today is 15, never 16: the trial ends at the last day's end.
    expect(await screen.findByText(/Período de teste: 15 dias restantes/)).toBeInTheDocument();
  });

  it("mostra que o cancelamento está em andamento", async () => {
    mocks.get.mockResolvedValue(active(pro, { leads: 10, properties: 3, users: 2 }));
    let finish!: (value: unknown) => void;
    mocks.cancel.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    render(<Subscription />);
    await screen.findByText("Plano Atual: Pro");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar renovação" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await within(screen.getByRole("dialog")).findByRole("button", { name: "Cancelando…" })).toBeDisabled();
    finish({ status: "CANCELLED", plan: pro, dev_mode: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("destaca o upgrade agendado com os recursos que passam a valer", async () => {
    mocks.get.mockResolvedValue(snapshot({
      subscription: { status: "TRIALING", plan: starter, subscription_id: "subs_t", trial_ends_at: new Date(Date.now() + 12 * 86_400_000).toISOString(), pending_change: { id: "subu_a", plan: pro, requested_at: "2026-10-03T00:00:00Z" }, dev_mode: true },
    }));
    render(<Subscription />);
    const panel = await screen.findByRole("region", { name: "Mudança agendada" });
    expect(panel).toHaveTextContent("Seu upgrade para Pro está agendado");
    expect(panel).toHaveTextContent("1.000 leads");
    expect(panel).toHaveTextContent(pro.highlights[0]);
    expect(panel).toHaveTextContent("O Starter continua valendo até lá.");
  });

  it("permite voltar a assinar depois de encerrar o teste", async () => {
    mocks.get.mockResolvedValue(snapshot({
      subscription: { status: "CANCELLED", plan: starter, subscription_id: "subs_t", cancellation_reason: "missing_features", dev_mode: true },
      usage: { leads: 10, properties: 3, users: 2 },
    }));
    render(<Subscription />);
    await screen.findByText("Plano Atual: Starter");
    expect(screen.getByText("Renovação cancelada")).toBeInTheDocument();
    expect(screen.getByText(/Assinatura encerrada e nenhuma cobrança foi feita/)).toBeInTheDocument();
    expect(within(screen.getByLabelText("Plano Starter")).getByRole("button", { name: "Começar 15 dias grátis" })).toBeEnabled();
  });

  it("bloqueia novo plano enquanto há período pago a cumprir", async () => {
    mocks.get.mockResolvedValue(snapshot({
      subscription: { status: "CANCELLED", plan: starter, subscription_id: "subs_t", paid_through: "2027-01-01T12:00:00Z", dev_mode: true },
      usage: { leads: 10, properties: 3, users: 2 },
    }));
    render(<Subscription />);
    await screen.findByText("Plano Atual: Starter");
    expect(screen.getByText(/Você mantém o acesso até 01\/01\/2027/)).toBeInTheDocument();
    const card = screen.getByLabelText("Plano Starter");
    expect(within(card).getByRole("button", { name: "Começar 15 dias grátis" })).toBeDisabled();
    expect(within(card).getByText(/uma nova contratação vale a partir do fim do período pago/)).toBeInTheDocument();
  });

  it("celebra a ativação destacando o que o plano libera", async () => {
    window.history.replaceState({}, "", "/assinatura?payment=returned");
    mocks.get.mockResolvedValue(active());
    render(<Subscription />);
    const panel = await screen.findByRole("region", { name: "Assinatura liberada" });
    expect(panel).toHaveTextContent("Tudo pronto: Starter liberado");
    expect(panel).toHaveTextContent(highlights[0]);
    expect(window.location.search).toBe("");
    fireEvent.click(within(panel).getByRole("button", { name: "Começar a usar" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Assinatura liberada" })).not.toBeInTheDocument());
  });

  it("incentiva o upgrade quando o uso se aproxima do limite", async () => {
    mocks.get.mockResolvedValue(active(starter, { leads: 190, properties: 3, users: 2 }));
    render(<Subscription />);
    await screen.findByText("Plano Atual: Starter");
    const nudge = screen.getByText(/Você já usa 95% de leads cadastrados do Starter/).parentElement!;
    expect(within(nudge).getByText(/O Pro amplia para 1.000 leads/)).toBeInTheDocument();
    expect(within(nudge).getByRole("button", { name: /Fazer upgrade/ })).toBeInTheDocument();
  });

  it("conduz o cancelamento com consequências, motivo e oferta de redução", async () => {
    mocks.get.mockResolvedValue(active(pro, { leads: 10, properties: 3, users: 2 }));
    mocks.cancel.mockResolvedValue({ status: "CANCELLED", plan: pro, dev_mode: true });
    // Midday keeps the formatted date stable regardless of the test timezone.
    render(<Subscription />);
    await screen.findByText("Plano Atual: Pro");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar renovação" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Você continua com acesso até 01/01/2027");
    expect(dialog).toHaveTextContent("nada é apagado");
    expect(within(dialog).getByRole("button", { name: "Mudar para Starter e continuar" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Falta um recurso que eu preciso" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith("missing_features"));
    expect(await screen.findByText(/Cancelamento confirmado/)).toBeInTheDocument();
  });

  it("mantém checkout e cancelamento fora de perfis somente leitura", async () => {
    mocks.canManage = false;
    mocks.get.mockResolvedValue(snapshot({
      subscription: { status: "PENDING", plan: null, checkout: { id: "bill_a", url: "https://app.abacatepay.com/pay/bill_a", plan: starter }, dev_mode: true },
    }));
    render(<Subscription />);
    await screen.findByText(/Plano solicitado/);
    expect(screen.queryByRole("button", { name: /Começar|Assinar|Cancelar|Encerrar|upgrade/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Continuar pagamento/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("O administrador da conta pode mudar o plano.").length).toBeGreaterThan(0);
  });

  it("mostra erro visível e tenta de novo em vez de inventar faturas", async () => {
    mocks.get.mockRejectedValueOnce(new Error("offline"));
    render(<Subscription />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível consultar");
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByText("Nenhum pagamento confirmado.")).toBeInTheDocument();
  });

  it("ignora respostas da imobiliária anterior", async () => {
    let finish!: (value: SubscriptionSnapshot) => void;
    mocks.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<Subscription />);
    mocks.tenant = "tenant-b";
    view.rerender(<Subscription />);
    await screen.findByText("Plano Atual: Nenhum");
    finish(active({ ...starter, name: "Previous company" }));
    await waitFor(() => expect(screen.queryByText(/Previous company/)).not.toBeInTheDocument());
  });

  it("recusa URLs de checkout e comprovante fora do provedor", () => {
    for (const value of ["javascript:alert(1)", "https://evil.test", "https://app.abacatepay.com.evil.test/pay", "https://user:pass@app.abacatepay.com/pay"]) expect(safeSubscriptionURL(value)).toBeNull();
    expect(safeSubscriptionURL("https://app.abacatepay.com/pay/test")).toBe("https://app.abacatepay.com/pay/test");
  });
});
