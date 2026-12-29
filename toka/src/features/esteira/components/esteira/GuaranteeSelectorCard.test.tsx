import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../../../../shared/ui/tooltip";
import { GuaranteeSelectorCard } from "./GuaranteeSelectorCard";
import { buildGuaranteeDetailsPayload } from "./guarantee/guaranteeFormState";
import type { GuaranteeView } from "../../../../shared/services/guarantee.service";

const mockUseDealGuarantee = vi.fn();
const mockSelectForDeal = vi.fn();
let mockPerms: Record<string, boolean> = { "deals:write": true, "deals:approve": true };

vi.mock("../../../../shared/context/AuthContext", () => ({
  useOptionalAuth: () => ({ user: { current_company_id: "tenant-1" } }),
}));

vi.mock("../../../../shared/context/PermissionsContext", () => ({
  usePermissionsContext: () => ({ can: (perm: string) => Boolean(mockPerms[perm]) }),
}));

vi.mock("../../../../shared/hooks/useDealGuarantee", () => ({
  useDealGuarantee: (...args: unknown[]) => mockUseDealGuarantee(...args),
  dealGuaranteeQueryKey: (dealId: string, tenantId?: string) => ["deal-guarantee", tenantId, dealId],
}));

vi.mock("../../../../shared/services/guarantee.service", async () => {
  const actual = await vi.importActual<typeof import("../../../../shared/services/guarantee.service")>(
    "../../../../shared/services/guarantee.service",
  );
  return {
    ...actual,
    guaranteeService: {
      ...actual.guaranteeService,
      selectForDeal: (...args: unknown[]) => mockSelectForDeal(...args),
    },
  };
});

function baseView(overrides: Partial<GuaranteeView> = {}): GuaranteeView {
  return {
    active: null,
    history: [],
    accepted_options: ["SEGURO_FIANCA", "CAUCAO", "FIADOR"],
    policy: {
      enabled_types: ["SEGURO_FIANCA", "CAUCAO", "FIADOR"],
      default_income_multiple: 3,
      ocr_confidence_threshold: 0.85,
      doc_max_age_days: 90,
      matricula_max_age_days: 30,
      renewal_alert_days: [60, 30],
      block_signature_without_guarantee: true,
      require_active_for_keys: true,
      allow_pending_post_sign_types: ["SEGURO_FIANCA"],
      include_commission_in_royalties: false,
    },
    ...overrides,
  };
}

function renderCard(view: GuaranteeView) {
  mockUseDealGuarantee.mockReturnValue({
    data: view,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <GuaranteeSelectorCard dealId="deal-1" baseRentReais={3200} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("GuaranteeSelectorCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPerms = { "deals:write": true, "deals:approve": true };
  });

  it("shows empty-overlap warning and disables save when no guarantee intersects", () => {
    renderCard(baseView({ accepted_options: [] }));
    expect(screen.getByText(/Nenhuma modalidade de garantia em comum/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Salvar simulação \/ registro/i })).toBeDisabled();
  });

  it("resets policy ref and provider fields when switching guarantee type", () => {
    renderCard(baseView());
    const provider = screen.getByLabelText("Seguradora / Garantidora / Banco") as HTMLInputElement;
    const policyRef = screen.getByLabelText("Nº da apólice / proposta / ref.") as HTMLInputElement;
    fireEvent.change(provider, { target: { value: "Porto Seguro" } });
    fireEvent.change(policyRef, { target: { value: "AP-999" } });
    expect(provider.value).toBe("Porto Seguro");
    expect(policyRef.value).toBe("AP-999");

    fireEvent.click(screen.getByRole("button", { name: /^Caução/i }));
    const caucaoRef = screen.getByLabelText("Nº da apólice / proposta / ref.") as HTMLInputElement;
    expect(caucaoRef.value).toBe("");
    expect(screen.getByText(/Teto legal \(Art\. 38 §2º\)/i)).toBeInTheDocument();
  });

  it("disables selection and hides save button when user lacks deals:write", () => {
    mockPerms = { "deals:write": false, "deals:approve": false };
    renderCard(baseView());
    expect(screen.getByRole("button", { name: /^Seguro-fiança/i })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Salvar simulação/i })).not.toBeInTheDocument();
  });

  it("does not leak advance_payment_art42 outside SEM_GARANTIA in details payload", () => {
    const seguro = buildGuaranteeDetailsPayload({
      selectedType: "SEGURO_FIANCA",
      subtype: "DINHEIRO",
      providerName: " Porto ",
      registrationNumber: "123",
      notaryOffice: "2º RI",
      savingsAccountSummary: "Ag 0001",
    });
    expect(seguro).toEqual({ provider_name: "Porto" });

    const sem = buildGuaranteeDetailsPayload({
      selectedType: "SEM_GARANTIA",
      subtype: "DINHEIRO",
      providerName: "Porto",
      registrationNumber: "123",
      notaryOffice: "2º RI",
      savingsAccountSummary: "Ag 0001",
    });
    expect(sem).toEqual({ advance_payment_art42: true });
  });

  it("hydrates condominium and monthly IPTU when property loads after guarantee view", () => {
    mockPerms = { "deals:write": true, "deals:approve": true };
    const view = baseView();
    mockUseDealGuarantee.mockReturnValue({
      data: view,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <GuaranteeSelectorCard dealId="deal-async" baseRentReais={3000} condominiumReais={0} iptuMonthlyReais={0} />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    expect(screen.getAllByText(/R\$\s*3\.000,00/).length).toBeGreaterThan(0);

    rerender(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <GuaranteeSelectorCard dealId="deal-async" baseRentReais={3000} condominiumReais={600} iptuMonthlyReais={200} />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    // Pacote mensal base = 3000 + 600 + 200 = R$ 3.800,00
    expect(screen.getAllByText(/R\$\s*3\.800,00/).length).toBeGreaterThan(0);
  });
});
