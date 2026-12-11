import { buildContractVariableData } from "../utils/contractVariableData";
import { DOCX_SCALAR_OVERRIDES_KEY, extractDocxTemplateVariables, fillDocxTemplate } from "../utils/docx";

export type SimulationDealScenario = "SALE" | "RENT";

export interface SampleSimulationResult {
  filledBase64: string;
  variableCount: number;
  customKeys: string[];
  sampleData: Record<string, unknown>;
}

const SAMPLE_PROPERTY = {
  id: "sample-prop-1",
  title: "Apartamento Garden Vila Nova Conceição, 142m²",
  status: "published",
  condition: "used",
  capture_exclusivity: "exclusive",
  area: 142,
  built_area: 142,
  land_area: 142,
  bedrooms: 3,
  suites: 2,
  bathrooms: 3,
  parking_spots: 2,
  floor: 2,
  condo_fee: 1850,
  iptu: 420,
  price: 1850000,
  rental_price: 8500,
  pricing: {
    sale_price: { current_amount: 1850000 },
    rent_price: { current_amount: 8500 },
    condominium_fee: { current_amount: 1850 },
    property_tax: { current_amount: 420 },
  },
  legal: {
    registration_number: "Matrícula nº 128.450 — 4º Oficial de Registro de Imóveis de São Paulo/SP",
    notary_office: "4º Oficial de Registro de Imóveis de São Paulo/SP",
    deed_status: "regular",
  },
  registry_number: "Matrícula nº 128.450 — 4º Oficial de Registro de Imóveis de São Paulo/SP",
  cartorio_name: "4º Oficial de Registro de Imóveis de São Paulo/SP",
  address: {
    street: "Rua Afonso Braz",
    number: "420",
    complement: "Apto 21 — Garden",
    neighborhood: "Vila Nova Conceição",
    city: "São Paulo",
    state: "SP",
    postalCode: "04511-000",
  },
  capturing_brokers: [{ id: "broker-1", role: "captador", creci: "CRECI-SP 189432-F" }],
};

const SAMPLE_COMPANY = {
  id: "company-sample",
  name: "Horizonte Imóveis Ltda",
  legal_name: "Horizonte Negócios Imobiliários Ltda.",
  tax_id: "12.345.678/0001-90",
  email: "contato@horizonteimoveis.com.br",
  phone: "(11) 3045-9000",
  address: {
    street: "Av. Brigadeiro Faria Lima",
    number: "2100",
    complement: "Conj. 142",
    district: "Jardim Paulistano",
    city: "São Paulo",
    state: "SP",
    zip_code: "01451-001",
  },
};

const SAMPLE_COMPANY_SETTINGS = {
  creci: "CRECI-SP 042180-J",
  website: "https://horizonteimoveis.com.br",
};

const SAMPLE_BROKERS = {
  "broker-1": {
    id: "broker-1",
    name: "Marina Vasconcelos",
    email: "marina@horizonteimoveis.com.br",
    phone: "(11) 99812-3456",
    creci: "CRECI-SP 189432-F",
  },
};

const SAMPLE_PARTIES = [
  {
    id: "party-buyer",
    role: "buyer",
    kind: "person",
    name: "Lucas Ferreira Mendes",
    document: "384.910.225-09",
    email: "lucas.mendes@email.com",
    phone: "(11) 99123-4567",
    is_primary: true,
    custom_fields: {
      marital_status: "married",
      nationality: "Brasileiro",
      profession: "Engenheiro Civil",
      rg: "42.918.304-1 SSP/SP",
      address: "Alameda Campinas, 890, Jardim Paulista, São Paulo - SP",
    },
  },
  {
    id: "party-seller",
    role: "seller",
    kind: "person",
    name: "Helena Duarte Nogueira",
    document: "195.442.818-44",
    email: "helena.nogueira@email.com",
    phone: "(11) 98765-4321",
    is_primary: true,
    custom_fields: {
      marital_status: "single",
      nationality: "Brasileira",
      profession: "Arquiteta",
      rg: "29.310.884-2 SSP/SP",
      address: "Rua Jacques Félix, 180, Vila Nova Conceição, São Paulo - SP",
    },
  },
  {
    id: "party-tenant",
    role: "tenant",
    kind: "person",
    name: "Rafael Costa Alencar",
    document: "412.665.908-12",
    email: "rafael.alencar@email.com",
    phone: "(11) 97654-3210",
    is_primary: true,
    custom_fields: {
      marital_status: "single",
      nationality: "Brasileiro",
      profession: "Médico",
      rg: "38.221.009-X SSP/SP",
      address: "Rua Oscar Freire, 1450, Pinheiros, São Paulo - SP",
    },
  },
  {
    id: "party-owner",
    role: "owner",
    kind: "person",
    name: "Helena Duarte Nogueira",
    document: "195.442.818-44",
    email: "helena.nogueira@email.com",
    phone: "(11) 98765-4321",
    is_primary: true,
    custom_fields: {
      marital_status: "single",
      nationality: "Brasileira",
      profession: "Arquiteta",
      rg: "29.310.884-2 SSP/SP",
      address: "Rua Jacques Félix, 180, Vila Nova Conceição, São Paulo - SP",
    },
  },
  {
    id: "party-guarantor",
    role: "guarantor",
    kind: "person",
    name: "Roberto Alencar Silva",
    document: "098.112.334-70",
    email: "roberto.alencar@email.com",
    phone: "(11) 98444-1122",
    custom_fields: {
      marital_status: "married",
      nationality: "Brasileiro",
      profession: "Empresário",
      address: "Rua Estados Unidos, 510, Jardim América, São Paulo - SP",
    },
  },
  {
    id: "party-witness",
    role: "witness",
    kind: "person",
    name: "Camila Souza Prado",
    document: "330.918.772-18",
    email: "camila.prado@horizonteimoveis.com.br",
    phone: "(11) 98111-2233",
  },
];

export function buildSampleContractVariableData(
  scenario: SimulationDealScenario,
): Record<string, unknown> {
  const isRent = scenario === "RENT";
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const startIso = `${yyyy}-${mm}-${dd}`;
  const endIso = `${yyyy + 2}-${mm}-${dd}`;

  return buildContractVariableData({
    dealDetails: {
      id: "deal-sample-1",
      type: scenario,
      status: "CONTRACT",
      value: isRent ? 8500 : 1850000,
      commission: isRent ? 8500 : 111000,
      commission_percentage: 6,
      parties: SAMPLE_PARTIES,
      proposals: [
        {
          id: "proposal-sample-1",
          value: isRent ? 8500 : 1780000,
          down_payment: 100000,
          entry_amount: 434000,
          financed_amount: 1246000,
          status: "ACCEPTED",
          payment_method: isRent ? "BANK_SLIP" : "FINANCING",
          created_at: new Date().toISOString(),
        },
      ],
      due_diligence: {
        status: "APPROVED",
        cnd_status: "OK",
        score_serasa: 860,
        monthly_income: isRent ? 28000 : 45000,
        updated_at: startIso,
      },
      broker_id: "broker-1",
      broker_participations: [{ broker_id: "broker-1", role: "captador", percentage: 100 }],
    } as never,
    property: SAMPLE_PROPERTY as never,
    signers: [
      {
        id: "sig-1",
        name: isRent ? "Rafael Costa Alencar" : "Lucas Ferreira Mendes",
        email: isRent ? "rafael.alencar@email.com" : "lucas.mendes@email.com",
        role: isRent ? "inquilino" : "comprador",
        status: "PENDING",
      },
      {
        id: "sig-2",
        name: "Helena Duarte Nogueira",
        email: "helena.nogueira@email.com",
        role: isRent ? "proprietario" : "vendedor",
        status: "PENDING",
      },
    ] as never,
    buyerLead: null,
    sellerLead: null,
    brokersById: SAMPLE_BROKERS as never,
    ownerLeadsById: {},
    rentalStartDate: startIso,
    rentalEndDate: endIso,
    computedEndDate: endIso,
    firstChargeDate: startIso,
    firstChargeType: "same_month_pro_rata",
    defaultDueDay: 10,
    contract: {
      id: "contract-sample-1",
      type: scenario,
      status: "DRAFT",
      signature_provider: "documenso",
      start_date: startIso,
      end_date: endIso,
    } as never,
    company: SAMPLE_COMPANY as never,
    companySettings: SAMPLE_COMPANY_SETTINGS,
    financialDefaults: {
      admin_fee_pct: 8,
      default_late_fee_pct: 2,
      default_monthly_interest_pct: 1,
    },
    rentalChargeConfig: isRent
      ? ({
          id: "rcc-sample-1",
          contract_id: "contract-sample-1",
          tenant_id: "company-sample",
          property_id: "sample-prop-1",
          tenant_party_id: "party-tenant",
          owner_id: "party-owner",
          start_date: startIso,
          end_date: endIso,
          first_charge_date: startIso,
          first_charge_type: "same_month_pro_rata",
          default_due_day: 10,
          monthly_amount: 850_000,
          first_charge_paid: false,
          monthly_product_revision: 1,
          bundled_items: [
            { key: "CONDOMINIO", description: "Condomínio", amount_cents: 185_000, enabled: true },
            { key: "IPTU", description: "IPTU mensal", amount_cents: 42_000, enabled: true },
          ],
          created_at: startIso,
          updated_at: startIso,
        } as never)
      : null,
    utilityAccounts: isRent
      ? ([
          {
            id: "util-1",
            tenant_id: "company-sample",
            contract_id: "contract-sample-1",
            property_id: "sample-prop-1",
            type: "ENERGIA",
            provider: "Enel SP",
            account_number: "998120-3",
            responsible_party: "TENANT",
            estimated_amount_cents: 28_000,
            auto_pay_enabled: false,
            status: "ACTIVE",
            created_at: startIso,
            updated_at: startIso,
          },
          {
            id: "util-2",
            tenant_id: "company-sample",
            contract_id: "contract-sample-1",
            property_id: "sample-prop-1",
            type: "AGUA",
            provider: "Sabesp",
            account_number: "445210-1",
            responsible_party: "TENANT",
            estimated_amount_cents: 14_000,
            auto_pay_enabled: false,
            status: "ACTIVE",
            created_at: startIso,
            updated_at: startIso,
          },
        ] as never)
      : null,
    entryInspection: isRent
      ? ({
          id: "insp-sample-1",
          tenant_id: "company-sample",
          property_id: "sample-prop-1",
          contract_id: "contract-sample-1",
          type: "ENTRY",
          scheduled_date: startIso,
          completed_date: startIso,
          inspector_id: "insp-1",
          inspector_name: "Carlos Eduardo Viana",
          status: "Concluída",
          created_at: startIso,
          updated_at: startIso,
        } as never)
      : null,
    propertyKeys: [
      {
        id: "key-1",
        tenant_id: "company-sample",
        property_id: "sample-prop-1",
        code: "CH-420A",
        location: "Painel Portaria",
        status: "AVAILABLE",
        created_at: startIso,
        updated_at: startIso,
      },
      {
        id: "key-2",
        tenant_id: "company-sample",
        property_id: "sample-prop-1",
        code: "CH-420B",
        location: "Cofre Agência",
        status: "AVAILABLE",
        created_at: startIso,
        updated_at: startIso,
      },
    ] as never,
    saleBillingDraft: isRent
      ? null
      : {
          mode: "INSTALLMENTS",
          down_payment_cents: 43_400_000,
          installment_amount_cents: 25_000_000,
          installment_count: 4,
          first_due_date: startIso,
          recurrence_interval_days: 30,
          composite: {
            dacao_amount_cents: 15_000_000,
            dacao_description: "Veículo quitado conforme termo anexo",
            saldo_amount_cents: 26_600_000,
            saldo_due_date: endIso,
            saldo_description: "Financiamento bancário após liberação do FGTS",
          },
        },
  });
}

/**
 * Populates a template DOCX base64 using realistic PT-BR sample deal data and
 * highlights custom/unrecognized keys with readable `[exemplo: key]` tokens.
 */
export function simulateTemplatePreview(
  templateBase64: string,
  scenario: SimulationDealScenario,
): SampleSimulationResult {
  const baseData = buildSampleContractVariableData(scenario);
  const templateKeys = extractDocxTemplateVariables(templateBase64, baseData);
  const customKeys: string[] = [];
  const scalarOverrides: Record<string, string> = {};
  const simulationData: Record<string, unknown> = { ...baseData };

  for (const key of templateKeys) {
    if (!(key in simulationData) || simulationData[key] === "" || simulationData[key] === undefined) {
      if (!(key in baseData)) {
        customKeys.push(key);
        const placeholder = `[exemplo: ${key}]`;
        simulationData[key] = placeholder;
        scalarOverrides[key] = placeholder;
      }
    }
  }

  if (Object.keys(scalarOverrides).length > 0) {
    simulationData[DOCX_SCALAR_OVERRIDES_KEY] = scalarOverrides;
  }

  const filledBase64 = fillDocxTemplate(templateBase64, simulationData);
  return {
    filledBase64,
    variableCount: templateKeys.length,
    customKeys,
    sampleData: simulationData,
  };
}
