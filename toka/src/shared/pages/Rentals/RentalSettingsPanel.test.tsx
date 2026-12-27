import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ReminderRule } from "../../services/reminderRule.service";
import type { UtilityAccount } from "../../services/utilityAccount.service";
import { RentalSettingsPanel } from "./RentalSettingsPanel";

type PanelProps = ComponentProps<typeof RentalSettingsPanel>;

const makeMutation = () => ({
  isPending: false,
  mutate: vi.fn(),
  mutateAsync: vi.fn(async () => undefined),
});

const makeUtilityAccount = (
  overrides: Partial<UtilityAccount> = {},
): UtilityAccount => ({
  id: "util-1",
  tenant_id: "tenant-1",
  contract_id: "contract-1",
  property_id: "prop-1",
  type: "SEGURO",
  provider: "Seguradora",
  account_number: "POL-123",
  responsible_party: "TENANT",
  estimated_amount_cents: 8_000,
  payment_method: "Boleto",
  auto_pay_enabled: true,
  status: "ACTIVE",
  billing_mode: "BUNDLED",
  bundled_item_key: "seguro_fianca",
  apply_pro_rata: false,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

const makeReminderRule = (
  overrides: Partial<ReminderRule> = {},
): ReminderRule => ({
  id: "rule-1",
  tenant_id: "tenant-1",
  name: "Lembrete antes do vencimento",
  trigger_type: "BEFORE_DUE",
  offset_days: 3,
  channels: ["whatsapp", "email"],
  template: "Olá {{nome}}, seu aluguel vence em 3 dias.",
  enabled: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

const buildProps = (overrides: Partial<PanelProps> = {}): PanelProps => ({
  selectedContract: {
    id: "8e38ef08-1234-4567-8901-000000000000",
    display_id: "8e38ef08",
    client: "Ariano Suassuna",
    property_title: "Lodon Residence",
    value: 3_200,
  },
  activeModal: "cobrancas",
  setActiveModal: vi.fn(),
  settingsTab: "plano",
  setSettingsTab: vi.fn(),
  formatCurrency: (val) => `R$ ${val.toFixed(2)}`,
  utilityAccounts: [makeUtilityAccount()],
  utilityAccountsLoading: false,
  updateUtilityAccountMutation: makeMutation(),
  reminderRules: [makeReminderRule()],
  reminderRulesLoading: false,
  updateReminderRuleMutation: makeMutation(),
  deleteReminderRuleMutation: makeMutation(),
  runRemindersNowMutation: makeMutation(),
  setEditingRule: vi.fn(),
  setReminderRuleModalOpen: vi.fn(),
  editingPaymentForAccount: null,
  setEditingPaymentForAccount: vi.fn(),
  paymentMethodDraft: "",
  setPaymentMethodDraft: vi.fn(),
  utilityTypeLabel: (type) => (type === "SEGURO" ? "Seguro" : String(type)),
  utilityTypeIcon: () => null,
  rentalChargeConfig: null,
  rentalChargeConfigLoading: false,
  chargesCount: 0,
  defaultAdminFeePct: 10,
  defaultLateFeePct: 2,
  defaultMonthlyInterestPct: 1,
  onOpenComposition: vi.fn(),
  onLaunchUtilityCharge: vi.fn(),
  onEditUtilityAccount: vi.fn(),
  canSyncBundledBills: true,
  onSyncBundledBills: vi.fn(),
  syncBundledBillsPending: false,
  createRentalChargeConfigMutation: makeMutation(),
  updateRentalChargeConfigMutation: makeMutation(),
  generateRentalChargesMutation: makeMutation(),
  chargeConfigForm: {
    monthlyAmount: "3200",
    defaultDueDay: "10",
    firstChargeDate: "2026-12-10",
    firstChargeType: "same_month_pro_rata",
    adminFeePct: "10",
    lateFeePct: "2",
    monthlyInterestPct: "1",
  },
  setChargeConfigForm: vi.fn(),
  updateContractRatesMutation: makeMutation(),
  handleSaveContractRates: vi.fn(),
  handleSaveChargeConfig: vi.fn(),
  handleGenerateCharges: vi.fn(),
  chargeConfigLocked: false,
  ...overrides,
});

describe("RentalSettingsPanel", () => {
  it("expõe tabs acessíveis com suporte a quebra responsiva em telas estreitas", async () => {
    const user = userEvent.setup();
    const setSettingsTab = vi.fn();
    render(<RentalSettingsPanel {...buildProps({ setSettingsTab })} />);

    const tablist = screen.getByRole("tablist", { name: /Etapas do plano financeiro/i });
    expect(tablist).toHaveClass("flex-wrap");

    const planoTab = screen.getByRole("tab", { name: /Plano e composição/i });
    const contasTab = screen.getByRole("tab", { name: /Contas e pagamentos/i });
    const reguaTab = screen.getByRole("tab", { name: /Régua de Comunicação/i });

    expect(planoTab).toHaveAttribute("aria-selected", "true");
    expect(contasTab).toHaveAttribute("aria-selected", "false");
    expect(contasTab).toHaveClass("flex-auto");

    await user.click(contasTab);
    expect(setSettingsTab).toHaveBeenCalledWith("contas");

    await user.click(reguaTab);
    expect(setSettingsTab).toHaveBeenCalledWith("regua");
  });

  it("empilha cabeçalho, resumo e campos do plano no mobile sem forçar col-span-2", () => {
    render(<RentalSettingsPanel {...buildProps({ settingsTab: "plano" })} />);

    const interestLabel = screen.getByText(/Juros por Atraso \(% ao mês\)/i);
    expect(interestLabel.parentElement).toHaveClass("sm:col-span-2");
    expect(interestLabel.parentElement).not.toHaveClass("col-span-2");

    const tenantLabel = screen.getByText("Inquilino:");
    expect(tenantLabel.parentElement?.parentElement).toHaveClass("grid-cols-1", "sm:grid-cols-2");

    const saveButton = screen.getByRole("button", { name: /Criar plano-base/i });
    expect(saveButton.parentElement).toHaveClass("flex-col-reverse", "sm:flex-row");
  });

  it("empilha cabeçalho e ações dos cartões na aba Contas para evitar sobreposição no mobile", () => {
    render(
      <RentalSettingsPanel
        {...buildProps({
          settingsTab: "contas",
          rentalChargeConfig: {
            id: "cfg-1",
            tenant_id: "tenant-1",
            contract_id: "contract-1",
            property_id: "prop-1",
            tenant_party_id: "party-1",
            owner_id: "owner-1",
            start_date: "2026-12-01",
            end_date: "2027-12-01",
            first_charge_date: "2026-12-10",
            first_charge_type: "same_month_pro_rata",
            default_due_day: 10,
            monthly_amount: 320_000,
            first_charge_paid: false,
            monthly_product_revision: 1,
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          },
        })}
      />,
    );

    const sectionTitle = screen.getByText("Contas, responsabilidades e lançamentos");
    expect(sectionTitle.parentElement?.parentElement).toHaveClass(
      "flex-col",
      "sm:flex-row",
    );

    const paymentMethodButton = screen.getByRole("button", { name: /Forma de pagamento/i });
    const actionsRow = paymentMethodButton.parentElement;
    expect(actionsRow).toHaveClass(
      "flex-wrap",
      "w-full",
      "sm:w-auto",
      "pt-3",
      "border-t",
      "sm:border-t-0",
      "sm:pt-0",
    );
    expect(actionsRow?.parentElement).toHaveClass("flex-col", "sm:flex-row");
  });

  it("empilha barra lateral dos cartões da Régua de Comunicação no mobile", () => {
    render(<RentalSettingsPanel {...buildProps({ settingsTab: "regua" })} />);

    const toggleRuleButton = screen.getByRole("button", { name: /Alternar regra de lembrete/i });
    const editRuleButton = screen.getByRole("button", { name: /Editar regra de lembrete/i });
    expect(toggleRuleButton).toHaveAttribute("type", "button");
    expect(editRuleButton.parentElement).toHaveClass("mt-0", "sm:mt-4");
    expect(editRuleButton.parentElement?.parentElement).toHaveClass(
      "flex-row",
      "border-t",
      "sm:flex-col",
      "sm:border-t-0",
      "sm:border-l",
    );
  });

  it("desabilita Emitir cobranças previstas quando todas as cobranças do plano já foram emitidas", () => {
    render(
      <RentalSettingsPanel
        {...buildProps({
          settingsTab: "plano",
          chargesCount: 31,
          rentalChargeConfig: {
            id: "cfg-1",
            tenant_id: "tenant-1",
            contract_id: "contract-1",
            property_id: "prop-1",
            tenant_party_id: "party-1",
            owner_id: "owner-1",
            start_date: "2026-12-01",
            end_date: "2029-06-01",
            first_charge_date: "2026-12-10",
            first_charge_type: "same_month_pro_rata",
            default_due_day: 10,
            monthly_amount: 300_000,
            first_charge_paid: false,
            monthly_product_revision: 1,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
        })}
      />,
    );

    const btn = screen.getByRole("button", { name: /Cobranças já emitidas/i });
    expect(btn).toBeDisabled();
    expect(
      screen.getByText(/Todas as 31 cobranças previstas pelo plano já foram emitidas\./i),
    ).toBeInTheDocument();
  });

  it("mantém Emitir cobranças previstas ativo enquanto faltarem cobranças do plano", () => {
    render(
      <RentalSettingsPanel
        {...buildProps({
          settingsTab: "plano",
          chargesCount: 12,
          rentalChargeConfig: {
            id: "cfg-1",
            tenant_id: "tenant-1",
            contract_id: "contract-1",
            property_id: "prop-1",
            tenant_party_id: "party-1",
            owner_id: "owner-1",
            start_date: "2026-12-01",
            end_date: "2029-06-01",
            first_charge_date: "2026-12-10",
            first_charge_type: "same_month_pro_rata",
            default_due_day: 10,
            monthly_amount: 300_000,
            first_charge_paid: false,
            monthly_product_revision: 1,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
        })}
      />,
    );

    expect(screen.getByRole("button", { name: /Emitir cobranças previstas/i })).toBeEnabled();
  });

  it("respeita taxa de administração 0% no resumo sem cair no default da imobiliária", () => {
    render(
      <RentalSettingsPanel
        {...buildProps({
          settingsTab: "plano",
          defaultAdminFeePct: 10,
          chargeConfigForm: {
            monthlyAmount: "3500",
            defaultDueDay: "10",
            firstChargeDate: "2027-01-10",
            firstChargeType: "same_month_pro_rata",
            adminFeePct: "0",
            lateFeePct: "2",
            monthlyInterestPct: "1",
          },
        })}
      />,
    );

    expect(screen.getAllByText(/R\$ 0\.00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/R\$ 3500\.00/).length).toBeGreaterThan(0);
  });
});
