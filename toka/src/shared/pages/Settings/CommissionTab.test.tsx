import { act, createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CommissionTab } from "./CommissionTab";
import type { TabRef } from "./_shared";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  getRules: vi.fn(),
  updateRules: vi.fn(),
}));

vi.mock("../../services/tenantFinancialSettings.service", () => ({
  tenantFinancialSettingsService: { get: api.getSettings, update: api.updateSettings },
}));
vi.mock("../../services/commissionRules.service", () => ({
  commissionRulesService: { get: api.getRules, update: api.updateRules },
}));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: { permission: "owner" } }),
}));
vi.mock("../../permissions/Can", () => ({
  Can: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const settings = {
  tenant_id: "c1",
  default_late_fee_pct: 2,
  default_monthly_interest_pct: 1,
  default_due_day: 10,
  default_commission_pct_rent: 100,
  default_commission_pct_sale: 6,
  default_currency: "BRL",
  payout_proof_required: true,
  admin_fee_pct: 10,
  default_lease_term_months: 30,
  default_inss_pct: 0,
  default_iss_pct: 0,
  updated_at: "",
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getSettings.mockResolvedValue(settings);
  api.getRules.mockResolvedValue([]);
  api.updateSettings.mockResolvedValue(settings);
  api.updateRules.mockResolvedValue([]);
});

describe("CommissionTab — configuração de comissão fail-closed", () => {
  it("não mostra defaults editáveis nem grava quando uma leitura falha", async () => {
    api.getSettings.mockRejectedValueOnce(new Error("offline"));
    const ref = createRef<TabRef>();
    render(
      <MemoryRouter>
        <CommissionTab ref={ref} onChange={vi.fn()} />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar as configurações");
    expect(screen.queryByLabelText("Comissão padrão VENDA (%)")).not.toBeInTheDocument();
    await expect(ref.current!.save()).rejects.toThrow("Carregue");
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(api.updateRules).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Percentual de comissão padrão")).toBeInTheDocument();
    await act(async () => {
      await ref.current!.save();
    });
    expect(api.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ default_commission_pct_sale: 6 }));
    expect(api.updateRules).toHaveBeenCalled();
  });

  it("permite configurar e salvar distribuição de Locação sem sobrescrever Venda", async () => {
    const saleRules = [
      { tenant_id: "c1", deal_type: "SALE", role: "captador", default_percentage: 30 },
      { tenant_id: "c1", deal_type: "SALE", role: "co_captador", default_percentage: 0 },
      { tenant_id: "c1", deal_type: "SALE", role: "visitador", default_percentage: 20 },
      { tenant_id: "c1", deal_type: "SALE", role: "atendente", default_percentage: 0 },
      { tenant_id: "c1", deal_type: "SALE", role: "fechamento", default_percentage: 50 },
      { tenant_id: "c1", deal_type: "SALE", role: "imobiliaria", default_percentage: 0 },
    ];
    const rentRules = [
      { tenant_id: "c1", deal_type: "RENT", role: "captador", default_percentage: 0 },
      { tenant_id: "c1", deal_type: "RENT", role: "co_captador", default_percentage: 0 },
      { tenant_id: "c1", deal_type: "RENT", role: "visitador", default_percentage: 0 },
      { tenant_id: "c1", deal_type: "RENT", role: "atendente", default_percentage: 0 },
      { tenant_id: "c1", deal_type: "RENT", role: "fechamento", default_percentage: 100 },
      { tenant_id: "c1", deal_type: "RENT", role: "imobiliaria", default_percentage: 0 },
    ];
    api.getRules.mockImplementation(async (dealType?: string) => (dealType === "RENT" ? rentRules : saleRules));
    api.updateRules.mockImplementation(async (payload: any) => payload.rules);

    const ref = createRef<TabRef>();
    render(
      <MemoryRouter>
        <CommissionTab ref={ref} onChange={vi.fn()} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Distribuição por papel do corretor")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Locação" }));
    expect(screen.getByText(/padrão é 100% para Fechamento/i)).toBeInTheDocument();

    const inputs = screen.getAllByRole("spinbutton");
    // Os primeiros 2 inputs são VENDA (%) e LOCAÇÃO (%); em seguida captador, co_captador, visitador, atendente, fechamento, imobiliaria.
    fireEvent.change(inputs[2], { target: { value: "30" } }); // captador
    fireEvent.change(inputs[6], { target: { value: "50" } }); // fechamento

    await act(async () => {
      await ref.current!.save();
    });

    expect(api.updateRules).toHaveBeenCalledTimes(1);
    expect(api.updateRules).toHaveBeenCalledWith({
      deal_type: "RENT",
      rules: expect.arrayContaining([
        { role: "captador", default_percentage: 30 },
        { role: "fechamento", default_percentage: 50 },
        { role: "imobiliaria", default_percentage: 20 },
      ]),
    });
  });
});
