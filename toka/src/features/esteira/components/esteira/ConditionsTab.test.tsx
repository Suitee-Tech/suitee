import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContractStatus, type Contract } from "../../../../shared/contracts/types";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { addMonthsClamped } from "../../../../shared/lib/finance/rentalProration";
import { ConditionsTab } from "./ConditionsTab";
import type { NavigateEsteiraTab } from "./tabs";

const permissionMocks = vi.hoisted(() => ({
  can: vi.fn((_permission?: string) => true),
  isLoading: false,
}));

const financialMocks = vi.hoisted(() => ({
  getSettings: vi.fn(async (): Promise<Record<string, number>> => ({ default_due_day: 7, admin_fee_pct: 8 })),
  getDraft: vi.fn(async () => ({
    total_amount_cents: 100000,
    mode: "CASH",
    first_due_date: "2026-09-17",
    down_payment_cents: 0,
  })),
}));

vi.mock("../../../../shared/context/AuthUserContext", () => ({ useAuthUser: () => ({ user: null }) }));
vi.mock("../../../../shared/context/AuthContext", () => ({ useOptionalAuth: () => null }));
vi.mock("../../../../shared/context/PermissionsContext", () => ({ usePermissionsContext: () => permissionMocks }));
vi.mock("../../../../shared/services/tenantFinancialSettings.service", () => ({
  tenantFinancialSettingsService: { get: financialMocks.getSettings, update: vi.fn() },
}));
vi.mock("../../../../shared/services/saleBillingPlan.service", () => ({
  saleBillingPlanService: { getDraft: financialMocks.getDraft, upsertDraft: vi.fn() },
}));
vi.mock("../../../../shared/services/property.service", () => ({
  propertyService: { getById: vi.fn(async () => null) },
}));
vi.mock("../../../../shared/hooks/useDealGuarantee", () => ({
  useDealGuarantee: () => ({ data: { active: null, history: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("./GuaranteeSelectorCard", () => ({
  GuaranteeSelectorCard: () => <div>Card Garantia Locatícia</div>,
}));
vi.mock("./CommissionSplitCard", () => ({
  CommissionSplitCard: ({ deal }: { deal: DealDTO }) => (
    <div>
      <span>Card Comissão ({deal.type})</span>
      {deal.type === "RENT" && <span>comissão de intermediação</span>}
    </div>
  ),
}));
vi.mock("../../../../shared/components/BillingPlanWizard", () => ({ BillingPlanWizard: () => null }));

const saleDeal = {
  id: "deal-sale-1",
  tenant_id: "tenant-1",
  type: "SALE",
  status: "PROPOSAL",
  property_id: "prop-1",
  owner_id: "owner-1",
  customer_id: "buyer-1",
  broker_id: "broker-1",
  value: 1000,
  commission: 6,
  proposals: [],
  parties: [],
  signers: [],
} as unknown as DealDTO;

const rentDeal = {
  ...saleDeal,
  id: "deal-rent-1",
  type: "RENT",
  value: 3200,
  commission: 0,
} as unknown as DealDTO;

function isoToBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function brToISO(br: string): string {
  const [d, m, y] = br.split("/");
  return `${y}-${m}-${d}`;
}

function mount(
  dealDetails: DealDTO,
  options: {
    latestContract?: Contract | null;
    initialStep?: "garantia" | "comissao" | "financeiro";
    onGoToTab?: ReturnType<typeof vi.fn<NavigateEsteiraTab>>;
  } = {},
) {
  const onGoToTab = options.onGoToTab ?? vi.fn<NavigateEsteiraTab>();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    onGoToTab,
    ...render(
      <QueryClientProvider client={qc}>
        <ConditionsTab
          dealDetails={dealDetails}
          latestContract={options.latestContract}
          initialStep={options.initialStep}
          onRefresh={vi.fn()}
          onGoToTab={onGoToTab}
        />
      </QueryClientProvider>,
    ),
  };
}

describe("ConditionsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionMocks.can.mockReturnValue(true);
    permissionMocks.isLoading = false;
  });

  it("exibe 3 sub-etapas em locação e 2 em venda, com Comissão disponível em ambos", async () => {
    const user = userEvent.setup();
    const { onGoToTab, unmount } = mount(rentDeal);

    const rentTabs = await screen.findAllByRole("tab");
    expect(rentTabs.map((t) => t.textContent)).toEqual([
      expect.stringContaining("Garantia"),
      expect.stringContaining("Comissão"),
      expect.stringContaining("Plano financeiro"),
    ]);
    expect(rentTabs[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Card Garantia Locatícia")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Próxima etapa: Comissão/i }));
    expect(screen.getByText("Card Comissão (RENT)")).toBeInTheDocument();
    expect(screen.getByText(/comissão de intermediação/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Próxima etapa: Plano financeiro/i }));
    expect(screen.getByText("Plano financeiro antes do contrato")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Ir para Assinatura/i }));
    expect(onGoToTab).toHaveBeenCalledWith("contrato");

    unmount();

    mount(saleDeal);
    const saleTabs = await screen.findAllByRole("tab");
    expect(saleTabs.map((t) => t.textContent)).toEqual([
      expect.stringContaining("Comissão"),
      expect.stringContaining("Plano financeiro"),
    ]);
    expect(screen.queryByRole("tab", { name: /Garantia/i })).not.toBeInTheDocument();
    expect(screen.getByText("Card Comissão (SALE)")).toBeInTheDocument();
  });

  it("esconde o plano financeiro e não dispara chamadas financeiras sem permissão", async () => {
    permissionMocks.can.mockReturnValue(false);
    mount(rentDeal, { initialStep: "financeiro" });

    expect(await screen.findByText("Plano financeiro restrito")).toBeInTheDocument();
    expect(screen.queryByText("Plano financeiro antes do contrato")).not.toBeInTheDocument();
    expect(financialMocks.getSettings).not.toHaveBeenCalled();
    expect(financialMocks.getDraft).not.toHaveBeenCalled();
  });

  it("mostra o plano para quem tem acesso a cobranças (Operações)", async () => {
    permissionMocks.can.mockImplementation((permission?: string) => permission === "charges:write");
    mount(rentDeal, { initialStep: "financeiro" });

    expect(await screen.findByText("Plano financeiro antes do contrato")).toBeInTheDocument();
    expect(screen.queryByText("Plano financeiro restrito")).not.toBeInTheDocument();
  });

  it("adapta o término ao mudar início/prazo e ancora no último dia do mês", async () => {
    mount(rentDeal, { initialStep: "financeiro" });
    const start = await screen.findByLabelText(/Início do contrato/i);
    const term = screen.getByLabelText(/Prazo do contrato \(meses\)/i);
    const end = screen.getByLabelText(/Término do contrato/i);

    fireEvent.change(start, { target: { value: "2027-01-15" } });
    expect(term).toHaveValue(30);
    expect(end).toHaveValue("15/07/2029");

    fireEvent.change(term, { target: { value: "12" } });
    expect(end).toHaveValue("15/01/2028");

    fireEvent.change(end, { target: { value: "2028-07-15" } });
    expect(term).toHaveValue(18);

    fireEvent.change(start, { target: { value: "2026-08-31" } });
    // Com prazo atual de 18 meses (ano bissexto 2028): 29/02/2028.
    expect(end).toHaveValue("29/02/2028");

    fireEvent.change(term, { target: { value: "30" } });
    expect(end).toHaveValue("28/02/2029");
  });

  it("adota o prazo padrão configurado pela imobiliária", async () => {
    financialMocks.getSettings.mockResolvedValueOnce({
      default_due_day: 7,
      admin_fee_pct: 8,
      default_lease_term_months: 12,
    });
    mount(rentDeal, { initialStep: "financeiro" });

    const start = await screen.findByLabelText(/Início do contrato/i);
    const term = screen.getByLabelText(/Prazo do contrato \(meses\)/i);
    const end = screen.getByLabelText(/Término do contrato/i);

    await waitFor(() => {
      expect(term).toHaveValue(12);
      const startISO = brToISO((start as HTMLInputElement).value);
      expect(end).toHaveValue(isoToBR(addMonthsClamped(startISO, 12)));
    });
  });

  it("exibe estado vinculado quando o contrato já foi gerado", async () => {
    const existingContract = {
      id: "contract-1",
      deal_id: rentDeal.id,
      status: ContractStatus.DRAFT,
      content: "docx",
      signatories: [],
      type: "locacao",
      start_date: "2026-12-01T00:00:00Z",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      tenant_id: "tenant-1",
    } as Contract;
    mount(rentDeal, { initialStep: "financeiro", latestContract: existingContract });

    expect(await screen.findByText("Plano financeiro vinculado ao contrato")).toBeInTheDocument();
  });

  it("permite saltar de Plano financeiro para Comissão pelo botão de intermediação", async () => {
    const user = userEvent.setup();
    mount(rentDeal, { initialStep: "financeiro" });

    const adjustBtn = await screen.findByRole("button", { name: /Ajustar comissão e rateio/i });
    await user.click(adjustBtn);

    expect(screen.getByText("Card Comissão (RENT)")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Comissão/i })).toHaveAttribute("aria-selected", "true");
  });
});
