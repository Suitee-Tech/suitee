import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContractStatus, type Contract } from "../contracts/types";
import { useContractVariableData } from "./useContractVariableData";

const hookMocks = vi.hoisted(() => ({
  getCompanySettings: vi.fn(),
  getFinancialSettings: vi.fn(),
  getDealById: vi.fn(),
  getPropertyById: vi.fn(),
  getLeadById: vi.fn(),
  getBrokerById: vi.fn(),
  getSalePlanByContractId: vi.fn(),
  getSaleDraft: vi.fn(),
  getRentalConfigByContractId: vi.fn(),
  listUtilityAccounts: vi.fn(),
  getInspectionById: vi.fn(),
  listInspections: vi.fn(),
  listKeys: vi.fn(),
}));

vi.mock("../context/AuthContext", () => ({
  useOptionalAuth: () => ({
    user: { current_company_id: "comp-1" },
    companies: [
      {
        id: "comp-1",
        name: "Imobiliária Parceira",
        legal_name: "Imobiliária Parceira Ltda.",
        tax_id: "12345678000190",
        email: "contato@parceira.test",
        phone: "11999998888",
        type: "imobiliaria",
        is_active: true,
        address: {
          street: "Rua Central",
          number: "100",
          district: "Centro",
          city: "Campinas",
          state: "SP",
          zip_code: "13010100",
        },
      },
    ],
  }),
}));

vi.mock("../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: () => true,
    isLoading: false,
  }),
}));

vi.mock("../services/settings.service", () => ({
  settingsService: { getCompanySettings: hookMocks.getCompanySettings },
}));

vi.mock("../services/tenantFinancialSettings.service", () => ({
  tenantFinancialSettingsService: { get: hookMocks.getFinancialSettings },
}));

vi.mock("../services/deal.service", () => ({
  dealService: { getById: hookMocks.getDealById },
}));

vi.mock("../services/property.service", () => ({
  propertyService: { getById: hookMocks.getPropertyById },
}));

vi.mock("../services/lead.service", () => ({
  leadService: { getById: hookMocks.getLeadById },
}));

vi.mock("../services/broker.service", () => ({
  brokerService: { getById: hookMocks.getBrokerById },
}));

vi.mock("../services/saleBillingPlan.service", () => ({
  saleBillingPlanService: {
    getByContractId: hookMocks.getSalePlanByContractId,
    getDraft: hookMocks.getSaleDraft,
  },
}));

vi.mock("../services/rentalChargeConfig.service", () => ({
  rentalChargeConfigService: {
    getByContractId: hookMocks.getRentalConfigByContractId,
  },
}));

vi.mock("../services/utilityAccount.service", () => ({
  utilityAccountService: {
    list: hookMocks.listUtilityAccounts,
  },
}));

vi.mock("../services/inspection.service", () => ({
  inspectionService: {
    getById: hookMocks.getInspectionById,
    getAll: hookMocks.listInspections,
  },
}));

vi.mock("../services/key.service", () => ({
  keyService: {
    getAll: hookMocks.listKeys,
  },
}));

describe("useContractVariableData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hookMocks.getCompanySettings.mockResolvedValue({
      creci: "CRECI-SP 099881-J",
      website: "https://parceira.test",
    });
    hookMocks.getFinancialSettings.mockResolvedValue({
      default_due_day: 12,
      admin_fee_pct: 9,
      default_late_fee_pct: 2,
      default_monthly_interest_pct: 1,
    });
    hookMocks.getDealById.mockResolvedValue({
      data: {
        data: {
          id: "deal-1",
          type: "SALE",
          status: "CONTRACT",
          value: 600000,
          property_id: "prop-1",
          broker_id: "broker-1",
          parties: [
            { id: "p-1", role: "buyer", is_primary: true, name: "Comprador Teste", document: "68420573108" },
          ],
          broker_participations: [{ broker_id: "broker-cap", role: "captador", percentage: 50 }],
          due_diligence: { status: "APPROVED", cnd_status: "OK", monthly_income: 18000 },
        },
      },
    });
    hookMocks.getPropertyById.mockResolvedValue({
      data: {
        data: {
          id: "prop-1",
          title: "Casa Teste",
          legal: {
            registration_number: "Matrícula 12.345",
            notary_office: "2º CRI Campinas",
            deed_status: "regular",
          },
          capturing_brokers: [{ id: "broker-cap", role: "captador", creci: "CRECI-SP 55443-F" }],
        },
      },
    });
    hookMocks.getBrokerById.mockResolvedValue({ data: { data: { id: "broker-1", name: "Corretor Teste" } } });
    hookMocks.getSalePlanByContractId.mockResolvedValue({
      mode: "SINGLE",
      down_payment_cents: 10_000_000,
      installment_amount_cents: 50_000_000,
      installment_count: 1,
      first_due_date: "2026-11-20T00:00:00Z",
    });
    hookMocks.getRentalConfigByContractId.mockResolvedValue(null);
    hookMocks.listUtilityAccounts.mockResolvedValue([]);
    hookMocks.getInspectionById.mockResolvedValue({ data: null });
    hookMocks.listInspections.mockResolvedValue({ data: [] });
    hookMocks.listKeys.mockResolvedValue({ data: [{ id: "k-1", code: "CH-10" }] });
  });

  it("expõe company, CRECI da empresa, configurações financeiras e plano de venda em aditivos", async () => {
    const contract: Contract = {
      id: "ctr-1",
      deal_id: "deal-1",
      property_id: "prop-1",
      status: ContractStatus.ACTIVE,
      content: "",
      signatories: [{ id: "sig-1", name: "Comprador Teste", email: "c@test.com", role: "comprador" }],
      start_date: "2026-10-01T00:00:00Z",
      type: "SALE",
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
      tenant_id: "comp-1",
    };

    const { result } = renderHook(() => useContractVariableData(contract));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.data.property_notary_office).toBe("2º CRI Campinas");
      expect(result.current.data.company_creci).toBe("CRECI-SP 099881-J");
    });

    const data = result.current.data;
    expect(data.company_name).toBe("Imobiliária Parceira");
    expect(data.company_document).toBe("12.345.678/0001-90");
    expect(data.company_address_city).toBe("Campinas");
    expect(data.company_address_zip).toBe("13010-100");
    expect(data.contract_admin_fee_pct).toBe("9");
    expect(data.property_deed_status).toBe("Regular");
    expect(data.broker_listing_registration).toBe("CRECI-SP 55443-F");
    expect(data.broker_listing_pct).toBe("50");
    expect(String(data.due_diligence_monthly_income).replace(/\u00a0/g, " ")).toBe("R$ 18.000,00");
    expect(data.sale_payment_mode).toBe("À vista");
    expect(data.signers_count).toBe("1");
    expect(data.property_keys_count).toBe("1");
    expect(data.property_keys_codes).toBe("CH-10");
  });

  it("carrega itens embutidos, contas de consumo e vistoria de entrada em contratos de locação", async () => {
    hookMocks.getDealById.mockResolvedValueOnce({
      data: {
        data: {
          id: "deal-rent",
          type: "RENT",
          status: "CONTRACT",
          value: 4000,
          property_id: "prop-rent",
          parties: [{ id: "t-1", role: "tenant", is_primary: true, name: "Inquilino Teste" }],
        },
      },
    });
    hookMocks.getRentalConfigByContractId.mockResolvedValueOnce({
      bundled_items: [{ key: "IPTU", description: "IPTU", amount_cents: 25000, enabled: true }],
    });
    hookMocks.listUtilityAccounts.mockResolvedValueOnce([
      { id: "u1", type: "AGUA", provider: "Sabesp", responsible_party: "TENANT", estimated_amount_cents: 12000, status: "ACTIVE" },
    ]);
    hookMocks.getInspectionById.mockResolvedValueOnce({
      data: { id: "insp-entry", type: "ENTRY", scheduled_date: "2026-10-05", inspector_name: "Fernanda Vistoriadora" },
    });

    const contract: Contract = {
      id: "ctr-rent",
      deal_id: "deal-rent",
      property_id: "prop-rent",
      entry_inspection_id: "insp-entry",
      status: ContractStatus.ACTIVE,
      content: "",
      signatories: [],
      start_date: "2026-10-01T00:00:00Z",
      type: "RENT",
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
      tenant_id: "comp-1",
    };

    const { result } = renderHook(() => useContractVariableData(contract));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.data.inspection_entry_inspector).toBe("Fernanda Vistoriadora");
    });

    const norm = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ");
    expect(norm(result.current.data.rent_bundled_items_total)).toBe("R$ 250,00");
    expect(norm(result.current.data.utility_accounts_summary)).toBe("Água (Sabesp) — Resp.: Inquilino (R$ 120,00)");
    expect(result.current.data.inspection_entry_date).toBe("05/10/2026");
  });

  it("aplica overrides de renovação (prazo, aluguel, índice e garantia) nas variáveis do modelo", async () => {
    hookMocks.getDealById.mockResolvedValueOnce({
      data: {
        data: {
          id: "deal-rent-renew",
          type: "RENT",
          status: "CONTRACT",
          value: 3000,
          property_id: "prop-rent",
          parties: [{ id: "t-1", role: "tenant", is_primary: true, name: "Inquilino Teste" }],
        },
      },
    });

    const contract: Contract = {
      id: "ctr-rent-old",
      deal_id: "deal-rent-renew",
      property_id: "prop-rent",
      status: ContractStatus.ACTIVE,
      content: "",
      signatories: [],
      start_date: "2025-01-01T00:00:00Z",
      end_date: "2026-12-31T00:00:00Z",
      value: 3000,
      adjust_index: "IGPM",
      security_deposit: 6000,
      type: "locacao",
      created_at: "2025-01-01T00:00:00Z",
      updated_at: "2025-01-01T00:00:00Z",
      tenant_id: "comp-1",
    };

    const { result } = renderHook(() =>
      useContractVariableData(contract, {
        start_date: "2027-01-01T00:00:00Z",
        end_date: "2028-12-31T00:00:00Z",
        value: 3600,
        adjust_index: "IPCA",
        security_deposit: 7200,
      }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const norm = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ");
    expect(result.current.data.contract_start_date).toBe("01/01/2027");
    expect(result.current.data.contract_end_date).toBe("31/12/2028");
    expect(result.current.data.contract_term_months).toBe("23");
    expect(norm(result.current.data.contract_value)).toBe("R$ 3.600,00");
    expect(norm(result.current.data.rent_monthly_amount)).toBe("R$ 3.600,00");
    expect(norm(result.current.data.contract_security_deposit)).toBe("R$ 7.200,00");
    expect(result.current.data.contract_adjust_index).toBe("IPCA");
  });

  it("continua carregando imóvel e plano financeiro mesmo quando dealService.getById falha", async () => {
    hookMocks.getDealById.mockRejectedValueOnce(new Error("deal timeout"));
    const contract: Contract = {
      id: "ctr-fallback",
      deal_id: "deal-1",
      property_id: "prop-1",
      status: ContractStatus.ACTIVE,
      content: "",
      signatories: [],
      start_date: "2026-10-01T00:00:00Z",
      type: "SALE",
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
      tenant_id: "comp-1",
    };

    const { result } = renderHook(() => useContractVariableData(contract));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(hookMocks.getPropertyById).toHaveBeenCalledWith("prop-1");
    expect(result.current.data.property_notary_office).toBe("2º CRI Campinas");
    expect(result.current.data.sale_payment_mode).toBe("À vista");
    expect(result.current.data.property_keys_count).toBe("1");
  });

  it("resolve múltiplos proprietários declarados em property.owners via leadService.getById", async () => {
    hookMocks.getDealById.mockResolvedValueOnce({
      data: {
        data: {
          id: "deal-multi-owner",
          type: "SALE",
          status: "CONTRACT",
          value: 800000,
          property_id: "prop-multi",
          owner_id: "owner-1",
          parties: [],
        },
      },
    });
    hookMocks.getPropertyById.mockResolvedValueOnce({
      data: {
        data: {
          id: "prop-multi",
          title: "Sobrado Multi",
          owners: [
            { id: "owner-1", type: "person", percentage: 60 },
            { id: "owner-2", type: "person", percentage: 40 },
          ],
        },
      },
    });
    hookMocks.getLeadById.mockImplementation(async (id: string) => {
      if (id === "owner-1") return { id: "owner-1", name: "Maria Sócia", document: "11122233344" };
      if (id === "owner-2") return { id: "owner-2", name: "João Coproprietário", document: "55566677788" };
      return null;
    });

    const contract: Contract = {
      id: "ctr-multi",
      deal_id: "deal-multi-owner",
      property_id: "prop-multi",
      status: ContractStatus.ACTIVE,
      content: "",
      signatories: [],
      start_date: "2026-10-01T00:00:00Z",
      type: "SALE",
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
      tenant_id: "comp-1",
    };

    const { result } = renderHook(() => useContractVariableData(contract));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(hookMocks.getLeadById).toHaveBeenCalledWith("owner-1");
    expect(hookMocks.getLeadById).toHaveBeenCalledWith("owner-2");
    expect(result.current.data.property_owners_count).toBe("2");
    expect(result.current.data.property_owner_names).toContain("Maria Sócia");
    expect(result.current.data.property_owner_names).toContain("João Coproprietário");
  });
});
