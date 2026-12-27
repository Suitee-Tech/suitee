import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// O wizard importa serviços que constroem um cliente HTTP no import. Em modo
// SALE/commit nenhum deles é chamado no mount, mas stubamos os módulos para
// isolar a UI do cliente real (e de qualquer leitura de env).
vi.mock("../services/rentalChargeConfig.service", () => ({
  rentalChargeConfigService: {
    getByContractId: vi.fn().mockResolvedValue(null),
    updateBundledItems: vi.fn(),
  },
}));
vi.mock("../services/saleBillingPlan.service", () => ({
  saleBillingPlanService: {
    getByContractId: vi.fn().mockResolvedValue(null),
    getDraft: vi.fn().mockResolvedValue(null),
    create: vi.fn(),
    upsertDraft: vi.fn(),
  },
}));

import { BillingPlanWizard } from "./BillingPlanWizard";
import { rentalChargeConfigService } from "../services/rentalChargeConfig.service";
import { saleBillingPlanService } from "../services/saleBillingPlan.service";

afterEach(() => cleanup());

beforeAll(() => {
  // jsdom não implementa as APIs de ponteiro/scroll que o Radix Dialog (Sheet) usa.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.scrollIntoView ??= vi.fn();
  proto.hasPointerCapture ??= vi.fn(() => false);
  proto.setPointerCapture ??= vi.fn();
  proto.releasePointerCapture ??= vi.fn();
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const renderSale = () =>
  render(
    <BillingPlanWizard contractId="contract-1" contractType="SALE" onClose={vi.fn()} onSaved={vi.fn()} />,
  );

describe("BillingPlanWizard — máscara de moeda nos valores da venda", () => {
  it("mascara cada valor digitado como BRL (e não despeja o evento como '[object Object]')", () => {
    renderSale();
    // Ordem no DOM (modo À vista): valor total, entrada, dação, troca, saldo.
    const [total, entrada, dacao] = screen.getAllByPlaceholderText("R$ 0,00") as HTMLInputElement[];

    fireEvent.change(total, { target: { value: "150000" } });
    fireEvent.change(entrada, { target: { value: "50000" } });
    fireEvent.change(dacao, { target: { value: "12345" } });

    expect(total.value).toMatch(/1\.500,00/);
    expect(entrada.value).toMatch(/500,00/);
    expect(dacao.value).toMatch(/123,45/);
    for (const field of [total, entrada, dacao]) {
      expect(field.value).not.toContain("object Object");
    }
  });

  it("propaga o valor mascarado para o resumo da composição", () => {
    renderSale();
    const [total] = screen.getAllByPlaceholderText("R$ 0,00") as HTMLInputElement[];

    fireEvent.change(total, { target: { value: "150000" } });

    // O resumo usa formatMoneyBR; só renderiza certo se o round-trip
    // string→parseMoneyBR→número funcionar (o bug anterior gravava o evento).
    expect(screen.getAllByText(/1\.500,00/).length).toBeGreaterThan(0);
  });

  it("associa label, obrigatoriedade e estado do modo de recebimento", () => {
    renderSale();

    expect(screen.getByLabelText(/Valor total da venda/i)).toHaveAttribute("aria-required", "true");
    expect(screen.getByRole("group", { name: "Estrutura do recebimento" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "À vista" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Parcelado" }));
    expect(screen.getByRole("button", { name: "Parcelado" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText(/Número de parcelas/i)).toHaveAttribute("aria-required", "true");
  });

  it("mascara o valor por parcela no modo Parcelado", async () => {
    // Radix Dialog marca o body com pointer-events:none; desliga a checagem do userEvent.
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderSale();

    await user.click(screen.getByRole("button", { name: /parcelado/i }));
    const parcela = screen.getByPlaceholderText("Deixe em branco para calcular") as HTMLInputElement;
    fireEvent.change(parcela, { target: { value: "25000" } });

    expect(parcela.value).toMatch(/250,00/);
    expect(parcela.value).not.toContain("object Object");
  });

  it("calcula o recebimento à vista como a parcela única e salva apenas o rascunho", async () => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(
      <BillingPlanWizard
        contractId=""
        contractType="SALE"
        defaultTotalAmount={980_000}
        mode="draft"
        dealId="deal-1"
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /salvar plano financeiro/i }));

    await waitFor(() => {
      expect(saleBillingPlanService.upsertDraft).toHaveBeenCalledWith(
        "deal-1",
        expect.objectContaining({
          mode: "SINGLE",
          total_amount: 980_000,
          installment_count: 1,
          installment_amount: 980_000,
        }),
      );
    });
    expect(saleBillingPlanService.create).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("BillingPlanWizard — composição mensal da locação e pró-rata por item", () => {
  it("aplica pró-rata por padrão em Condomínio e cobrança integral em Seguro Fiança / Seguro Incêndio, permitindo ajuste", async () => {
    vi.mocked(rentalChargeConfigService.getByContractId).mockResolvedValueOnce({
      id: "cfg-rent-1",
      contract_id: "contract-rent-1",
      tenant_id: "t-1",
      property_id: "p-1",
      tenant_party_id: "tp-1",
      owner_id: "o-1",
      start_date: "2026-12-13",
      end_date: "2029-06-12",
      first_charge_date: "2027-01-09",
      first_charge_type: "same_month_pro_rata",
      default_due_day: 10,
      monthly_amount: 320_000,
      first_charge_paid: false,
      monthly_product_revision: 0,
      bundled_items: [],
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    });
    vi.mocked(rentalChargeConfigService.updateBundledItems).mockResolvedValueOnce({
      config: {} as any,
      charges_created: 3,
    });

    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(
      <BillingPlanWizard
        contractId="contract-rent-1"
        contractType="RENT"
        defaultMonthlyAmount={3200}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Condomínio" })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Condomínio" }));
    fireEvent.click(screen.getByRole("button", { name: "Seguro Fiança" }));
    fireEvent.click(screen.getByRole("button", { name: "Seguro Incêndio" }));

    const proRataCondo = screen.getByLabelText("Aplicar pró-rata no item 1") as HTMLInputElement;
    const proRataFianca = screen.getByLabelText("Aplicar pró-rata no item 2") as HTMLInputElement;
    const proRataIncendio = screen.getByLabelText("Aplicar pró-rata no item 3") as HTMLInputElement;

    expect(proRataCondo.checked).toBe(true);
    expect(proRataFianca.checked).toBe(false);
    expect(proRataIncendio.checked).toBe(false);

    // Usuário decide ativar pró-rata no Seguro Incêndio se for o caso do contrato
    fireEvent.click(proRataIncendio);
    expect(proRataIncendio.checked).toBe(true);

    const amountInputs = screen.getAllByPlaceholderText("R$ 0,00") as HTMLInputElement[];
    fireEvent.change(amountInputs[0], { target: { value: "30000" } });
    fireEvent.change(amountInputs[1], { target: { value: "8000" } });
    fireEvent.change(amountInputs[2], { target: { value: "4500" } });

    fireEvent.click(screen.getByRole("button", { name: "Salvar composição" }));

    await waitFor(() => {
      expect(rentalChargeConfigService.updateBundledItems).toHaveBeenCalledWith("cfg-rent-1", [
        expect.objectContaining({ key: "condominio", amount_cents: 30_000, enabled: true, apply_pro_rata: true }),
        expect.objectContaining({ key: "seguro_fianca", amount_cents: 8_000, enabled: true, apply_pro_rata: false }),
        expect.objectContaining({ key: "seguro_incendio", amount_cents: 4_500, enabled: true, apply_pro_rata: true }),
      ]);
    });
  });

  it("gera chaves únicas custom_N ao remover e adicionar item personalizado", async () => {
    vi.mocked(rentalChargeConfigService.getByContractId).mockResolvedValueOnce({
      id: "cfg-rent-2",
      contract_id: "contract-rent-2",
      tenant_id: "t-1",
      property_id: "p-1",
      tenant_party_id: "tp-1",
      owner_id: "o-1",
      start_date: "2026-12-13",
      end_date: "2029-06-12",
      first_charge_date: "2027-01-09",
      first_charge_type: "same_month_pro_rata",
      default_due_day: 10,
      monthly_amount: 300_000,
      first_charge_paid: false,
      monthly_product_revision: 0,
      bundled_items: [],
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    });
    vi.mocked(rentalChargeConfigService.updateBundledItems).mockResolvedValueOnce({
      config: {} as any,
      charges_created: 1,
    });

    render(
      <BillingPlanWizard contractId="contract-rent-2" contractType="RENT" defaultMonthlyAmount={3000} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Item personalizado" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "Item personalizado" }));
    fireEvent.click(screen.getByRole("button", { name: "Item personalizado" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover item 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Item personalizado" }));

    const amountInputs = screen.getAllByPlaceholderText("R$ 0,00") as HTMLInputElement[];
    fireEvent.change(amountInputs[0], { target: { value: "5000" } });
    fireEvent.change(amountInputs[1], { target: { value: "6000" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar composição" }));

    await waitFor(() => {
      expect(rentalChargeConfigService.updateBundledItems).toHaveBeenCalledWith("cfg-rent-2", [
        expect.objectContaining({ key: "custom_2", amount_cents: 5000 }),
        expect.objectContaining({ key: "custom_3", amount_cents: 6000 }),
      ]);
    });
  });

  it("pré-preenche Condomínio e IPTU mensal ao clicar nos atalhos quando há valores padrão", async () => {
    vi.mocked(rentalChargeConfigService.getByContractId).mockResolvedValueOnce({
      id: "cfg-rent-defaults",
      tenant_id: "t1",
      property_id: "p1",
      contract_id: "contract-rent-defaults",
      tenant_party_id: "tp1",
      owner_id: "o1",
      start_date: "2026-12-13",
      end_date: "2029-06-12",
      first_charge_date: "2027-01-09",
      first_charge_type: "same_month_pro_rata",
      default_due_day: 10,
      monthly_amount: 300_000,
      first_charge_paid: false,
      monthly_product_revision: 0,
      bundled_items: [],
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    });
    vi.mocked(rentalChargeConfigService.updateBundledItems).mockResolvedValueOnce({
      config: {} as any,
      charges_created: 1,
    });

    render(
      <BillingPlanWizard
        contractId="contract-rent-defaults"
        contractType="RENT"
        defaultMonthlyAmount={3000}
        defaultCondominiumCents={60_000}
        defaultIptuMonthlyCents={20_000}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Condomínio" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "Condomínio" }));
    fireEvent.click(screen.getByRole("button", { name: "IPTU" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar composição" }));

    await waitFor(() => {
      expect(rentalChargeConfigService.updateBundledItems).toHaveBeenCalledWith("cfg-rent-defaults", [
        expect.objectContaining({ key: "condominio", amount_cents: 60_000 }),
        expect.objectContaining({ key: "iptu", amount_cents: 20_000 }),
      ]);
    });
  });

  it("carrega plano de venda já existente em modo somente leitura sem permitir duplicação", async () => {
    vi.mocked(saleBillingPlanService.getByContractId).mockResolvedValueOnce({
      id: "plan-sale-1",
      tenant_id: "t-1",
      contract_id: "contract-sale-existing",
      mode: "INSTALLMENTS",
      total_amount_cents: 60000000,
      down_payment_cents: 10000000,
      installment_count: 10,
      installment_amount_cents: 5000000,
      first_due_date: "2027-01-10T00:00:00Z",
      recurrence_interval_days: 30,
      product_revision: 1,
      created_at: "2026-12-10T00:00:00Z",
      updated_at: "2026-12-10T00:00:00Z",
    });

    render(
      <BillingPlanWizard contractId="contract-sale-existing" contractType="SALE" onClose={vi.fn()} onSaved={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Plano de recebimento já configurado/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /materializar recebíveis/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Fechar" }).length).toBeGreaterThanOrEqual(2);
  });
});
