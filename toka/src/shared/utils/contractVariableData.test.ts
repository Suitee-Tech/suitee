import { describe, expect, it } from "vitest";

import { ContractStatus } from "../contracts/types";
import { buildContractVariableData } from "./contractVariableData";

/**
 * Dia de vencimento vem das configurações da imobiliária. Quando a configuração
 * não existe, o chamador precisa poder dizer "não há dia" — e o builder não pode
 * transformar isso numa data plausível e errada.
 */
const rentalArgs = {
  dealDetails: { type: "RENT", parties: [], value: 3430 } as never,
  property: null,
  signers: [],
  buyerLead: null,
  sellerLead: null,
  brokersById: {},
  ownerLeadsById: {},
  rentalStartDate: "2026-09-14",
  rentalEndDate: "2029-03-14",
  computedEndDate: "2029-03-14",
  firstChargeDate: "2026-09-14",
  firstChargeType: "same_month_pro_rata" as const,
};

const build = (defaultDueDay: number) =>
  buildContractVariableData({
    ...rentalArgs,
    contract: { type: "locacao" } as never,
    defaultDueDay,
  });

describe("buildContractVariableData · datas ausentes", () => {
  // Contrato de locação sem data de primeira cobrança (ou sem término) montava
  // `new Date("T00:00:00Z")`, que é inválida: `.toISOString()` lançava
  // `RangeError: Invalid time value` e derrubava a página inteira do contrato.
  it("não quebra e deixa as variáveis vazias quando faltam datas", () => {
    const data = buildContractVariableData({
      ...rentalArgs,
      rentalStartDate: "",
      rentalEndDate: "",
      computedEndDate: "",
      firstChargeDate: "",
      contract: { type: "locacao" } as never,
      defaultDueDay: 10,
    });
    expect(data.contract_start_date_iso).toBe("");
    expect(data.rent_standard_due_date).toBe("");
  });

  it("degrada para valores válidos em vez de lançar", () => {
    expect(() =>
      buildContractVariableData({
        ...rentalArgs,
        rentalStartDate: "data-invalida",
        contract: { type: "locacao" } as never,
        defaultDueDay: 10,
      }),
    ).not.toThrow();
  });
});

describe("buildContractVariableData · vencimento padrão", () => {
  it("usa o dia configurado para a variável e para a data de vencimento", () => {
    const data = build(10);
    expect(data.rent_default_due_day).toBe("10");
    expect(data.rent_standard_due_date).toBe("10/10/2026");
  });

  it("respeita um dia diferente do padrão do sistema", () => {
    const data = build(25);
    expect(data.rent_default_due_day).toBe("25");
    expect(data.rent_standard_due_date).toBe("25/09/2026");
  });

  // `setUTCDate(0)` transborda para o último dia do mês anterior e valores
  // negativos andam para trás: davam uma data de vencimento plausível e errada
  // (0 → 01/10, -1 → 30/09) em vez de ficar em branco.
  it("não inventa data quando não há dia configurado", () => {
    for (const invalido of [0, -1, Number.NaN]) {
      const data = build(invalido);
      expect(data.rent_standard_due_date).toBe("");
    }
  });
});

describe("buildContractVariableData · vocabulário e qualificação", () => {
  it("uses actual qualification and explicit spouse/representative links", () => {
    const data = buildContractVariableData({
      ...rentalArgs, defaultDueDay: 10, contract: null,
      dealDetails: { id: "d1", type: "RENT", value: 3430, parties: [
        { id: "t1", role: "tenant", name: "Maria", document: "123", email: "maria@example.com", phone: "11999990001", is_primary: true,
          birth_date: "1990-04-30", representation: { type: "attorney", representative_party_id: "a1", requires_principal_signature: true, allow_representative_proposal: false },
          custom_fields: { rg: "RG123", orgao_expedidor: "SSP/SP", nacionalidade: "Brasileira", estado_civil: "Casada", regime_bens: "Comunhão parcial", naturalidade: "Campinas/SP", profissao: "Arquiteta", logradouro: "Rua A", numero: "45", bairro: "Centro", cidade: "São Paulo", uf: "SP", cep: "01000-000" } },
        { id: "s1", role: "spouse", spouse_of_party_id: "t1", name: "José", document: "456", email: "jose@example.com", phone: "11988880002" },
        { id: "a1", role: "attorney", name: "Ana", document: "789", email: "ana@example.com", phone: "11977770003" },
        { id: "o1", role: "owner", name: "Empresa A", custom_fields: { razao_social: "Empresa A Ltda", inscricao_estadual: "IE123" }, is_primary: true },
      ] } as never,
    });
    expect(data.tenant_nationality).toBe("Brasileira");
    expect(data.buyer_name).toBe("Maria");
    expect(data.tenant_marital_status).toBe("Casada");
    expect(data.tenant_marital_regime).toBe("Comunhão parcial");
    expect(data.tenant_birth_place).toBe("Campinas/SP");
    expect(data.tenant_identity_document).toBe("RG123");
    expect(data.tenant_rg_issuer).toBe("SSP/SP");
    expect(data.tenant_occupation).toBe("Arquiteta");
    expect(data.tenant_address).toBe("Rua A, 45, Centro, São Paulo - SP, CEP 01000-000");
    expect(data.tenant_birth_date_iso).toBe("1990-04-30");
    expect(data.tenants[0].birth_date_iso).toBe("1990-04-30");
    expect(data.tenant_spouse_name).toBe("José");
    expect(data.tenant_spouse_phone).toBe("(11) 98888-0002");
    expect(data.tenant_representative_name).toBe("Ana");
    expect(data.tenant_representative_phone).toBe("(11) 97777-0003");
    expect(data.tenants_emails_list).toBe("maria@example.com");
    expect(data.tenants_phones_list).toBe("(11) 99999-0001");
    expect(data.attorneys[0].represented_party_names_list).toBe("Maria");
    expect(data.landlord_company_legal_name).toBe("Empresa A Ltda");
    expect(data.landlord_company_state_registration).toBe("IE123");
    expect(data.parties[0].address).toBe(data.tenant_address);
  });
  it("keeps optional missing qualification empty and preserves legacy placeholders", () => {
    const data = build(10);
    expect(data.tenant_nationality).toBe("");
    expect(data.tenant_address).toBe("");
    expect(data.tenant_spouse_name).toBe("");
    expect(data.tenant_representative_name).toBe("");
    expect(data.property_registration).toBe("______________________");
    expect(data.tenant_2_name).toBe("______________________");
  });
  it("maps property/proposal fields, saved terms and English broker aliases", () => {
    const data = buildContractVariableData({
      ...rentalArgs, defaultDueDay: 10,
      dealDetails: { id: "d1", type: "RENT", value: 3430, broker_id: "b1", parties: [],
        broker_participations: [{ broker_id: "b1", role: "captador" }, { broker_id: "b2", role: "visitador" }],
        proposals: [{ id: "p1", value: 3430, counter_value: 3200, status: "ACCEPTED", payment_method: "PIX", created_at: "2026-09-12", notes: "Nota" }],
      } as never,
      brokersById: { b1: { id: "b1", name: "Ana", email: "ana@example.com" }, b2: { id: "b2", name: "Carlos" } } as never,
      property: { id: "p1", areas: { total_area_m2: 150, usable_area_m2: 120, land_area_m2: 200, built_area_m2: 140 },
        features: { bedrooms: 3, bathrooms: 2, suites: 1, parking_spaces: 0 }, capturing_brokers: [{ id: "b1", creci: "12345" }],
        address: { street: "Rua A", number: "10", neighborhood: "Centro", city: "SP", state: "SP", postal_code: "01000" },
        legal: { registration_number: "Matrícula 45.821" },
        amenities: ["Piscina"], pricing: {}, owner: { id: "o1", percentage: 100 },
      } as never,
      contract: { id: "c1", signatories: [], late_fee_pct: 2, monthly_interest_pct: 1, security_deposit: 6000, adjust_index: "IPCA", auto_adjust: true, next_adjustment: "2027-09-14" } as never,
    });
    expect(data.property_registration).toBe("Matrícula 45.821");
    expect(data.property_usable_area).toBe("120");
    expect(data.property_parking_spaces).toBe("0");
    expect(data.property_owners_count).toBe("1");
    expect(data.proposal_id).toBe("p1");
    expect(data.proposal_notes).toBe("Nota");
    expect(data.broker_listing_name).toBe(data.broker_captador_name);
    expect(data.broker_visiting_name).toBe(data.broker_visitador_name);
    expect(data.broker_primary_registration).toBe("12345");
    expect(data.contract_late_fee_pct).toBe("2");
    expect(data.contract_adjust_index).toBe("IPCA");
    expect(data.contract_auto_adjust).toBe("Sim");
    expect(data.contract_next_adjustment_iso).toBe("2027-09-14");
    expect(data.contract_next_adjustment_written).toBe("14 de setembro de 2027");
  });
});

describe("buildContractVariableData · datas e prazo efetivos", () => {
  it("uses actual months and clamps due days to the last day of the month", () => {
    const data = buildContractVariableData({ ...rentalArgs, defaultDueDay: 31, contract: null,
      rentalStartDate: "2026-01-31", rentalEndDate: "2027-01-31", firstChargeDate: "2026-01-31" });
    expect(data.contract_term_months).toBe("12");
    expect(data.rent_standard_due_date).toBe("28/02/2026");
    expect(data.rent_standard_due_date_iso).toBe("2026-02-28");
  });
  it("uses persisted dates when requested and editable dates during regeneration", () => {
    const args = { ...rentalArgs, defaultDueDay: 10, contract: { start_date: "2025-08-10T00:00:00Z", end_date: "2027-08-10T00:00:00Z" } as never };
    const saved = buildContractVariableData({ ...args, preferContractDates: true });
    expect(saved.contract_start_date_iso).toBe("2025-08-10");
    expect(saved.contract_end_date_iso).toBe("2027-08-10");
    expect(saved.contract_term_months).toBe("24");
    const edited = buildContractVariableData({ ...args, rentalStartDate: "2026-08-10", rentalEndDate: "2027-08-10" });
    expect(edited.contract_start_date_iso).toBe("2026-08-10");
    expect(edited.contract_term_months).toBe("12");
    const cleared = buildContractVariableData({ ...args, rentalStartDate: "", rentalEndDate: "", computedEndDate: "" });
    expect(cleared.contract_start_date_iso).toBe("");
    expect(cleared.contract_end_date_iso).toBe("");
  });
  it("uses saved sale dates and rejects rollover calendar dates", () => {
    const args = { ...rentalArgs, defaultDueDay: 10, dealDetails: { id: "d1", type: "SALE", value: 1000, parties: [] } as never,
      contract: { start_date: "2025-10-10", end_date: "2026-10-10" } as never };
    expect(buildContractVariableData(args).contract_start_date_iso).toBe("2025-10-10");
    const invalid = buildContractVariableData({ ...rentalArgs, defaultDueDay: 10, contract: null, rentalStartDate: "2026-02-30" });
    expect(invalid.contract_start_date_iso).toBe("");
    expect(invalid.contract_term_months).toBe("");
  });
});

describe("buildContractVariableData · compatibilidade dos fallbacks", () => {
  it("retains signer/lead fallbacks when a registered principal has blank contacts", () => {
    const data = buildContractVariableData({ ...rentalArgs, defaultDueDay: 10, contract: null,
      dealDetails: { id: "d1", type: "RENT", value: 3430, parties: [{ id: "t1", role: "tenant", is_primary: true, name: "", email: "", phone: "", document: "" }] } as never,
      buyerLead: { id: "l1", name: "Maria Cliente", email: "lead@example.com", phone: "119999999", document: "123", qualification: { profissao: "Arquiteta" } } as never,
      signers: [{ id: "s1", role: "inquilino", name: "Maria Signatária", email: "signer@example.com", status: "PENDING" }],
    });
    expect(data.tenant_name).toBe("Maria Signatária");
    expect(data.buyer_name).toBe("Maria Signatária");
    expect(data.tenant_email).toBe("signer@example.com");
    expect(data.tenant_phone).toBe("119999999");
    expect(data.tenant_document).toBe("123");
    expect(data.tenant_occupation).toBe("Arquiteta");
  });
});

it("does not borrow qualification from a lead linked to a different principal", () => {
  const data = buildContractVariableData({ ...rentalArgs, defaultDueDay: 10, contract: null,
    dealDetails: { id: "d1", type: "RENT", value: 3430, parties: [{ id: "t1", lead_id: "other", role: "tenant", name: "Ana", is_primary: true }] } as never,
    buyerLead: { id: "l1", name: "Maria", qualification: { nacionalidade: "Brasileira" } } as never,
  });
  expect(data.tenant_nationality).toBe("");
});

describe("buildContractVariableData · empresa", () => {
  it("expõe os dados reais da imobiliária no contrato", () => {
    const data = buildContractVariableData({
      ...rentalArgs,
      company: {
        id: "company-1",
        name: "Imobiliária Real",
        legal_name: "Imobiliária Real Ltda.",
        tax_id: "12.345.678/0001-90",
        email: "contato@real.test",
        phone: "(11) 99999-0000",
        address: {
          street: "Rua A", number: "10", district: "Centro", city: "São Paulo", state: "SP", zip_code: "01000-000",
        },
        type: "imobiliaria",
        is_active: true,
      },
      contract: null,
      defaultDueDay: 10,
    });

    expect(data.company_name).toBe("Imobiliária Real");
    expect(data.company_legal_name).toBe("Imobiliária Real Ltda.");
    expect(data.company_document).toBe("12.345.678/0001-90");
    expect(data.company_address).toContain("São Paulo");
  });
});

describe("buildContractVariableData · valores semânticos traduzidos", () => {
  it("traduz enums técnicos de negócio, imóvel, proposta, análise e contrato para português", () => {
    const saleData = buildContractVariableData({
      ...rentalArgs,
      defaultDueDay: 10,
      dealDetails: {
        id: "deal-1",
        type: "SALE",
        status: "CONTRACT",
        value: 850000,
        parties: [
          {
            id: "party-1",
            role: "buyer",
            kind: "person",
            name: "João Silva",
            is_primary: true,
            custom_fields: { marital_status: "married" },
            representation: { type: "attorney", representative_party_id: "rep-1", requires_principal_signature: true, allow_representative_proposal: false },
          },
          {
            id: "party-2",
            role: "owner",
            kind: "company",
            name: "Construtora Alfa",
          },
        ],
        proposals: [
          {
            id: "prop-1",
            value: 840000,
            status: "COUNTER_OFFER",
            payment_method: "CREDIT_CARD",
            created_at: "2026-10-01T00:00:00Z",
          },
        ],
        due_diligence: {
          status: "APPROVED",
          cnd_status: "OK",
          score_serasa: 820,
          updated_at: "2026-10-02T00:00:00Z",
        },
        broker_participations: [{ broker_id: "b1", role: "captador", percentage: 50 }],
      } as never,
      property: {
        id: "prop-1",
        status: "published",
        condition: "under_construction",
        capture_exclusivity: "exclusive",
        capturing_brokers: [{ id: "b2", role: "co_captador" }],
      } as never,
      brokersById: {
        b1: { id: "b1", name: "Corretor Um" } as never,
        b2: { id: "b2", name: "Corretor Dois" } as never,
      },
      signers: [
        { id: "s1", name: "João", email: "joao@test.com", role: "comprador", status: "OPENED" } as never,
      ],
      contract: {
        id: "contract-1",
        status: "PENDING_SIGNATURE",
        type: "SALE",
        signature_provider: "documenso",
      } as never,
    });

    expect(saleData.deal_type).toBe("Venda");
    expect(saleData.deal_type_label).toBe("Venda");
    expect(saleData.contract_type).toBe("Venda");
    expect(saleData.deal_status).toBe("Contrato");
    expect(saleData.property_status).toBe("Anunciado");
    expect(saleData.property_condition).toBe("Em construção");
    expect(saleData.property_capture_exclusivity).toBe("Exclusiva");
    expect(saleData.proposal_status).toBe("Contraproposta");
    expect(saleData.proposal_payment_method).toBe("Cartão de Crédito");
    expect(saleData.payment_method).toBe("Cartão de Crédito");
    expect(saleData.due_diligence_status).toBe("Aprovado");
    expect(saleData.due_diligence_cnd_status).toBe("Regular");
    expect(saleData.contract_status).toBe("Aguardando assinatura");
    expect(saleData.contract_signature_provider).toBe("Documenso");
    expect(saleData.property_capturing_brokers_summary).toBe("Co-captador: Corretor Dois");
    expect(saleData.broker_participations_summary).toBe("Captador: Corretor Um (50%)");
    expect(saleData.signers).toEqual([
      {
        name: "João",
        email: "joao@test.com",
        role: "Comprador",
        status: "Visualizado",
        signed_at: "",
        is_required: "Sim",
      },
    ]);
    expect((saleData.buyer as Record<string, unknown>).kind).toBe("Pessoa Física");
    expect((saleData.buyer as Record<string, unknown>).role).toBe("Comprador");
    expect((saleData.buyer as Record<string, unknown>).marital_status).toBe("Casado(a)");
    expect((saleData.buyer as Record<string, unknown>).representation_type).toBe("Procurador");
    expect((saleData.parties as Array<Record<string, unknown>>)[1].kind).toBe("Pessoa Jurídica");

    const rentPreviewData = build({ defaultDueDay: 10 }.defaultDueDay);
    expect(rentPreviewData.deal_type).toBe("Locação");
    expect(rentPreviewData.contract_type).toBe("Locação");
    expect(rentPreviewData.rent_first_charge_type).toBe("Mesmo mês (pro rata)");

    const uncreatedSaleContractData = buildContractVariableData({
      ...rentalArgs,
      defaultDueDay: 10,
      dealDetails: { type: "SALE", parties: [], value: 500000 } as never,
      contract: null,
    });
    expect(uncreatedSaleContractData.contract_type).toBe("Venda");
  });

  it("applies CPF/CNPJ, phone, CEP, and BRL currency masks across automatic contract variables", () => {
    const maskedData = buildContractVariableData({
      ...rentalArgs,
      defaultDueDay: 10,
      dealDetails: {
        id: "deal-mask-1",
        type: "SALE",
        value: 850000,
        parties: [
          {
            id: "buyer-1",
            lead_id: "lead-buyer-1",
            role: "buyer",
            is_primary: true,
            name: "Ana Compradora",
            document: "68420573108",
            phone: "+5511928384433",
          },
          {
            id: "seller-1",
            lead_id: "lead-seller-1",
            role: "seller",
            is_primary: true,
            name: "Imobiliária Vendedora Ltda",
            document: "12345678000190",
            phone: "1132324455",
          },
        ],
      } as never,
      buyerLead: {
        id: "lead-buyer-1",
        name: "Ana Compradora",
        qualification: {
          identity_document: "548923179",
          address_street: "Rua das Acácias",
          address_number: "240",
          address_postal_code: "01310100",
          spouse_document: "98765432100",
        },
      } as never,
      sellerLead: {
        id: "lead-seller-1",
        name: "Imobiliária Vendedora Ltda",
        qualification: {
          representative_document: "11122233344",
        },
      } as never,
      property: {
        id: "prop-mask-1",
        title: "Casa Centro",
        address: {
          street: "Av. Paulista",
          number: "1000",
          city: "São Paulo",
          state: "SP",
          postal_code: "01310100",
        },
        pricing: { sale_price: 850000 },
      } as never,
      company: {
        id: "comp-1",
        name: "Suitee Negócios",
        tax_id: "12345678000190",
        phone: "11988776655",
        address: {
          street: "Rua da Consolação",
          number: "500",
          city: "São Paulo",
          state: "SP",
          zip_code: "01301000",
        },
      } as never,
      contract: {
        id: "ctr-1",
        type: "SALE",
        value: 850000,
        late_fee_pct: 2,
      } as never,
    });

    expect(maskedData.buyer_document).toBe("684.205.731-08");
    expect(maskedData.buyer_phone).toBe("(11) 92838-4433");
    expect(maskedData.buyer_identity_document).toBe("548923179");
    expect(maskedData.buyer_address_postal_code).toBe("01310-100");
    expect(maskedData.buyer_address).toContain("CEP 01310-100");
    expect((maskedData.buyer as Record<string, unknown>).spouse_document).toBe("987.654.321-00");
    expect(maskedData.seller_document).toBe("12.345.678/0001-90");
    expect(maskedData.seller_phone).toBe("(11) 3232-4455");
    expect((maskedData.seller as Record<string, unknown>).representative_document).toBe("111.222.333-44");
    expect(maskedData.sellers_documents_list).toBe("12.345.678/0001-90");
    expect(maskedData.property_postal_code).toBe("01310-100");
    expect(maskedData.property_zip).toBe("01310-100");
    expect(maskedData.property_address).toContain("CEP 01310-100");
    expect(maskedData.company_document).toBe("12.345.678/0001-90");
    expect(maskedData.company_phone).toBe("(11) 98877-6655");
    expect(maskedData.company_address).toContain("CEP 01301-000");
    expect(maskedData.contract_late_fee_pct).toBe("2");
  });

  it("populates company CRECI/settings, notary legal metadata, composite sale billing draft, broker split/registrations, and due diligence income", () => {
    const norm = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ");
    const data = buildContractVariableData({
      ...rentalArgs,
      defaultDueDay: 10,
      contract: null,
      dealDetails: {
        id: "deal-rich-1",
        type: "SALE",
        status: "CONTRACT",
        value: 1000000,
        broker_id: "b-close",
        parties: [
          {
            id: "buyer-rich",
            role: "buyer",
            is_primary: true,
            name: "Lucas",
            due_diligence: { status: "APPROVED", cnd_status: "OK", monthly_income: 32000 },
          },
        ],
        proposals: [
          {
            id: "prop-rich",
            value: 980000,
            down_payment: 100000,
            installments: 10,
            status: "ACCEPTED",
            payment_method: "FINANCING",
            created_at: "2026-10-01T00:00:00Z",
          },
        ],
        broker_participations: [
          { broker_id: "b-cap", role: "captador", percentage: 40 },
          { broker_id: "b-vis", role: "visitador", percentage: 20 },
          { broker_id: "b-close", role: "fechamento", percentage: 40 },
        ],
      } as never,
      property: {
        id: "prop-rich-1",
        title: "Cobertura",
        legal: {
          registration_number: "Matrícula 99.100",
          notary_office: "3º Oficial de Registro de Imóveis",
          deed_status: "regular",
        },
        pricing: {
          sale_price: { current_amount: 1000000 },
          rent_price: { current_amount: 5000 },
          condominium_fee: { current_amount: 1200 },
          property_tax: { current_amount: 350 },
        },
        capturing_brokers: [
          { id: "b-cap", role: "captador", creci: "CRECI-SP 55110-F" },
          { id: "b-close", role: "fechamento", creci: "CRECI-SP 77880-F" },
        ],
      } as never,
      company: {
        id: "comp-1",
        name: "Horizonte",
        legal_name: "Horizonte Negócios Ltda.",
        tax_id: "12345678000190",
        email: "oi@horizonte.test",
        phone: "1130459000",
        type: "imobiliaria",
        is_active: true,
        address: {
          street: "Av. Paulista",
          number: "1500",
          complement: "Sala 10",
          district: "Bela Vista",
          city: "São Paulo",
          state: "SP",
          zip_code: "01310200",
        },
      },
      companySettings: {
        creci: "CRECI-SP 042180-J",
        website: "https://horizonte.test",
      },
      brokersById: {
        "b-cap": {
          id: "b-cap",
          name: "Captador Teste",
          role: "corretor",
          active: true,
          tenant_id: "t1",
          created_at: "",
          updated_at: "",
          phone: "11999991111",
        },
        "b-vis": {
          id: "b-vis",
          name: "Visitador Teste",
          role: "corretor",
          active: true,
          tenant_id: "t1",
          created_at: "",
          updated_at: "",
          phone: "11988882222",
          creci: "CRECI-SP 33440-F",
        },
        "b-close": {
          id: "b-close",
          name: "Fechamento Teste",
          role: "corretor",
          active: true,
          tenant_id: "t1",
          created_at: "",
          updated_at: "",
          phone: "11977773333",
        },
      },
      financialDefaults: {
        admin_fee_pct: 8,
        default_late_fee_pct: 2.5,
        default_monthly_interest_pct: 1,
        default_commission_pct_sale: 6,
      },
      rentalChargeConfig: {
        id: "rcc-1",
        contract_id: "c-1",
        tenant_id: "t-1",
        property_id: "prop-rich-1",
        tenant_party_id: "buyer-rich",
        owner_id: "owner-1",
        start_date: "2026-10-01",
        end_date: "2028-10-01",
        first_charge_date: "2026-10-01",
        first_charge_type: "same_month_pro_rata",
        default_due_day: 10,
        monthly_amount: 500000,
        first_charge_paid: false,
        monthly_product_revision: 1,
        bundled_items: [
          { key: "CONDOMINIO", description: "Condomínio", amount_cents: 120000, enabled: true },
          { key: "IPTU", description: "IPTU mensal", amount_cents: 35000, enabled: true },
          { key: "SEGURO", description: "Seguro inativo", amount_cents: 10000, enabled: false },
        ],
        created_at: "2026-10-01",
        updated_at: "2026-10-01",
      },
      utilityAccounts: [
        {
          id: "u1",
          tenant_id: "t-1",
          contract_id: "c-1",
          property_id: "prop-rich-1",
          type: "ENERGIA",
          provider: "Enel",
          account_number: "123",
          responsible_party: "TENANT",
          estimated_amount_cents: 25000,
          auto_pay_enabled: false,
          status: "ACTIVE",
          created_at: "2026-10-01",
          updated_at: "2026-10-01",
        },
        {
          id: "u2",
          tenant_id: "t-1",
          contract_id: "c-1",
          property_id: "prop-rich-1",
          type: "GAS",
          provider: "Comgás",
          account_number: "999",
          responsible_party: "OWNER",
          estimated_amount_cents: 9000,
          auto_pay_enabled: false,
          status: "INACTIVE",
          created_at: "2026-10-01",
          updated_at: "2026-10-01",
        },
      ],
      entryInspection: {
        id: "insp-1",
        tenant_id: "t-1",
        property_id: "prop-rich-1",
        contract_id: "c-1",
        type: "ENTRY",
        scheduled_date: "2026-10-01T10:00:00Z",
        completed_date: "2026-10-02T14:00:00Z",
        inspector_id: "i-1",
        inspector_name: "Marcos Vistoriador",
        status: "Concluída",
        created_at: "2026-10-01",
        updated_at: "2026-10-02",
      },
      propertyKeys: [
        {
          id: "k1",
          tenant_id: "t-1",
          property_id: "prop-rich-1",
          code: "CH-01",
          location: "Cofre",
          status: "AVAILABLE",
          created_at: "2026-10-01",
          updated_at: "2026-10-01",
        },
        {
          id: "k2",
          tenant_id: "t-1",
          property_id: "prop-rich-1",
          code: "CH-02",
          location: "Recepção",
          status: "AVAILABLE",
          created_at: "2026-10-01",
          updated_at: "2026-10-01",
        },
      ],
      saleBillingDraft: {
        mode: "INSTALLMENTS",
        down_payment_cents: 20_000_000,
        installment_amount_cents: 10_000_000,
        installment_count: 4,
        first_due_date: "2026-11-15T00:00:00Z",
        recurrence_interval_days: 30,
        composite: {
          dacao_amount_cents: 15_000_000,
          dacao_description: "Apartamento menor em permuta/dação",
          troca_amount_cents: 5_000_000,
          troca_description: "Veículo utilitário",
          saldo_amount_cents: 20_000_000,
          saldo_due_date: "2027-01-20T00:00:00Z",
          saldo_description: "Saldo após escritura",
        },
      },
    });

    expect(data.company_creci).toBe("CRECI-SP 042180-J");
    expect(data.company_website).toBe("https://horizonte.test");
    expect(data.company_address_street).toBe("Av. Paulista");
    expect(data.company_address_number).toBe("1500");
    expect(data.company_address_complement).toBe("Sala 10");
    expect(data.company_address_district).toBe("Bela Vista");
    expect(data.company_address_city).toBe("São Paulo");
    expect(data.company_address_state).toBe("SP");
    expect(data.company_address_zip).toBe("01310-200");

    expect(data.property_notary_office).toBe("3º Oficial de Registro de Imóveis");
    expect(data.property_cartorio_name).toBe("3º Oficial de Registro de Imóveis");
    expect(data.property_registry_number).toBe("Matrícula 99.100");
    expect(data.property_deed_status).toBe("Regular");
    expect(data.property_sale_price_written).toBe("Um milhão de reais");
    expect(data.property_rent_price_written).toBe("Cinco mil reais");
    expect(data.property_condominium_fee_written).toBe("Mil e duzentos reais");
    expect(data.property_property_tax_written).toBe("Trezentos e cinquenta reais");

    expect(data.sale_payment_mode).toBe("Parcelado");
    expect(norm(data.down_payment)).toBe("R$ 200.000,00");
    expect(norm(data.down_payment_amount)).toBe("R$ 200.000,00");
    expect(data.down_payment_written).toBe("Duzentos mil reais");
    expect(data.installments).toBe("4");
    expect(norm(data.installment_value)).toBe("R$ 100.000,00");
    expect(data.installment_value_written).toBe("Cem mil reais");
    expect(data.deal_value_words).toBe("Um milhão de reais");
    expect(norm(data.financed_amount)).toBe("R$ 800.000,00");
    expect(data.commission_pct).toBe("6");
    expect(norm(data.commission_value)).toBe("R$ 60.000,00");
    expect(data.commission_value_written).toBe("Sessenta mil reais");
    expect(data.proposal_value_written).toBe("Novecentos e oitenta mil reais");
    expect(data.sale_first_due_date).toBe("15/11/2026");
    expect(data.sale_first_due_date_written).toBe("15 de novembro de 2026");
    expect(data.sale_recurrence_interval_days).toBe("30");
    expect(norm(data.sale_dacao_amount)).toBe("R$ 150.000,00");
    expect(data.sale_dacao_amount_written).toBe("Cento e cinquenta mil reais");
    expect(data.sale_dacao_description).toBe("Apartamento menor em permuta/dação");
    expect(norm(data.sale_troca_amount)).toBe("R$ 50.000,00");
    expect(data.sale_troca_amount_written).toBe("Cinquenta mil reais");
    expect(data.sale_troca_description).toBe("Veículo utilitário");
    expect(norm(data.sale_saldo_amount)).toBe("R$ 200.000,00");
    expect(data.sale_saldo_amount_written).toBe("Duzentos mil reais");
    expect(data.sale_saldo_due_date).toBe("20/01/2027");
    expect(data.sale_saldo_due_date_written).toBe("20 de janeiro de 2027");
    expect(data.sale_saldo_description).toBe("Saldo após escritura");

    expect(data.contract_admin_fee_pct).toBe("8");
    expect(data.contract_late_fee_pct).toBe("2.5");
    expect(data.contract_monthly_interest_pct).toBe("1");

    expect(data.broker_primary_registration).toBe("CRECI-SP 77880-F");
    expect(data.broker_primary_phone).toBe("(11) 97777-3333");
    expect(data.broker_listing_registration).toBe("CRECI-SP 55110-F");
    expect(data.broker_listing_phone).toBe("(11) 99999-1111");
    expect(data.broker_visiting_registration).toBe("CRECI-SP 33440-F");
    expect(data.broker_visiting_phone).toBe("(11) 98888-2222");
    expect(data.broker_closing_registration).toBe("CRECI-SP 77880-F");
    expect(data.broker_closing_phone).toBe("(11) 97777-3333");
    expect(data.broker_listing_pct).toBe("40");
    expect(data.broker_visiting_pct).toBe("20");
    expect(data.broker_closing_pct).toBe("40");
    expect(norm(data.due_diligence_monthly_income)).toBe("R$ 32.000,00");
    expect(data.due_diligence_monthly_income_written).toBe("Trinta e dois mil reais");

    expect(norm(data.rent_bundled_items_total)).toBe("R$ 1.550,00");
    expect(norm(data.rent_bundled_items_summary)).toBe("Condomínio (R$ 1.200,00) — pró-rata; IPTU mensal (R$ 350,00) — pró-rata");
    expect(norm(data.utility_accounts_summary)).toBe("Energia elétrica (Enel) — Resp.: Inquilino (R$ 250,00)");
    expect(data.inspection_entry_date).toBe("02/10/2026");
    expect(data.inspection_entry_date_iso).toBe("2026-10-02");
    expect(data.inspection_entry_date_written).toBe("2 de outubro de 2026");
    expect(data.inspection_entry_inspector).toBe("Marcos Vistoriador");
    expect(data.property_keys_count).toBe("2");
    expect(data.property_keys_codes).toBe("CH-01; CH-02");
  });

  it("exposes iso and written date variants for deal, proposal, contract and entry inspection dates", () => {
    const data = buildContractVariableData({
      ...rentalArgs,
      defaultDueDay: 10,
      contract: {
        id: "ctr-dates",
        type: "RENT",
        status: "DRAFT",
        created_at: "2026-10-05T10:00:00Z",
        updated_at: "2026-10-05T10:00:00Z",
        start_date: "2026-10-10",
        signatories: [],
        content: "",
        tenant_id: "t1",
      } as never,
      dealDetails: {
        id: "deal-dates",
        type: "RENT",
        value: 3000,
        created_at: "2026-09-12T10:00:00Z",
        parties: [],
        proposals: [
          {
            id: "prop-dates",
            value: 3000,
            status: "ACCEPTED",
            created_at: "2026-09-20T14:00:00Z",
          },
        ],
      } as never,
      entryInspection: {
        id: "insp-dates",
        tenant_id: "t1",
        property_id: "p1",
        contract_id: "ctr-dates",
        type: "ENTRY",
        scheduled_date: "2026-10-08T09:00:00Z",
        inspector_id: "u1",
        inspector_name: "Ana",
        status: "Agendada",
        created_at: "2026-10-05",
        updated_at: "2026-10-05",
      },
    });

    expect(data.deal_created_at).toBe("12/09/2026");
    expect(data.deal_created_at_iso).toBe("2026-09-12");
    expect(data.deal_created_at_written).toBe("12 de setembro de 2026");
    expect(data.proposal_created_at).toBe("20/09/2026");
    expect(data.proposal_created_at_iso).toBe("2026-09-20");
    expect(data.proposal_created_at_written).toBe("20 de setembro de 2026");
    expect(data.contract_created_at).toBe("05/10/2026");
    expect(data.contract_created_at_iso).toBe("2026-10-05");
    expect(data.contract_created_at_written).toBe("5 de outubro de 2026");
    expect(data.inspection_entry_date).toBe("08/10/2026");
    expect(data.inspection_entry_date_iso).toBe("2026-10-08");
    expect(data.inspection_entry_date_written).toBe("8 de outubro de 2026");
  });

  it("resolves primary and listing broker phone and CRECI from capturing_brokers fallback when deal.broker_id is absent", () => {
    const data = buildContractVariableData({
      ...rentalArgs,
      defaultDueDay: 10,
      contract: null,
      dealDetails: { id: "d-fallback", type: "SALE", parties: [], value: 500000 } as never,
      property: {
        id: "p-fallback",
        capturing_brokers: [{ id: "b-caua", role: "captador", creci: "CRECI-SP 909090-F" }],
      } as never,
      brokersById: {
        "b-caua": {
          id: "b-caua",
          name: "Cauã de Souza",
          role: "corretor",
          email: "caua@cariri.com.br",
          phone: "11992827347",
          creci: "CRECI-SP 909090-F",
          active: true,
          tenant_id: "t1",
          created_at: "",
          updated_at: "",
        },
      },
    });

    expect(data.broker_primary_name).toBe("Cauã de Souza");
    expect(data.broker_primary_phone).toBe("(11) 99282-7347");
    expect(data.broker_primary_registration).toBe("CRECI-SP 909090-F");
    expect(data.broker_listing_name).toBe("Cauã de Souza");
    expect(data.broker_listing_phone).toBe("(11) 99282-7347");
    expect(data.broker_listing_registration).toBe("CRECI-SP 909090-F");
  });

  it("prioritizes readjusted contract.value over initial deal value for rent_monthly_amount", () => {
    const data = buildContractVariableData({
      ...rentalArgs,
      defaultDueDay: 10,
      dealDetails: { id: "d-rent", type: "RENT", parties: [], value: 3000 } as never,
      contract: {
        id: "ct-rent",
        status: ContractStatus.ACTIVE,
        type: "locacao",
        value: 3450,
        start_date: "2026-01-01T00:00:00Z",
        end_date: "2026-12-31T00:00:00Z",
      } as never,
    });

    const norm = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ");
    expect(norm(data.rent_monthly_amount)).toBe("R$ 3.450,00");
    expect(norm(data.contract_value)).toBe("R$ 3.450,00");
  });

  it("annotates rent_bundled_items_summary with integral vs pró-rata rules including utility account overrides", () => {
    const data = buildContractVariableData({
      ...rentalArgs,
      contract: null,
      defaultDueDay: 10,
      rentalChargeConfig: {
        id: "cfg-pr",
        tenant_id: "t1",
        property_id: "p1",
        contract_id: "c1",
        tenant_party_id: "tp1",
        owner_id: "o1",
        start_date: "2026-04-01",
        end_date: "2027-03-31",
        first_charge_date: "2026-04-10",
        first_charge_type: "same_month_pro_rata",
        default_due_day: 10,
        monthly_amount: 320000,
        first_charge_paid: false,
        monthly_product_revision: 1,
        bundled_items: [
          { key: "condominio", description: "Condomínio", amount_cents: 30000, enabled: true },
          { key: "seguro_fianca", description: "Seguro Fiança", amount_cents: 8000, enabled: true },
          { key: "seguro_incendio", description: "Seguro Incêndio", amount_cents: 4500, enabled: true },
        ],
        created_at: "2026-04-01",
        updated_at: "2026-04-01",
      },
      utilityAccounts: [
        {
          id: "ua-seg-inc",
          tenant_id: "t1",
          property_id: "p1",
          contract_id: "c1",
          type: "SEGURO",
          provider: "Porto Seguro",
          account_number: "999",
          estimated_amount_cents: 4500,
          auto_pay_enabled: false,
          responsible_party: "AGENCY",
          billing_mode: "BUNDLED",
          bundled_item_key: "seguro_incendio",
          apply_pro_rata: true,
          status: "ACTIVE",
          created_at: "2026-04-01",
          updated_at: "2026-04-01",
        },
      ],
    });

    const norm = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ");
    expect(norm(data.rent_bundled_items_summary)).toBe(
      "Condomínio (R$ 300,00) — pró-rata; Seguro Fiança (R$ 80,00) — integral; Seguro Incêndio (R$ 45,00) — pró-rata",
    );
  });
});
