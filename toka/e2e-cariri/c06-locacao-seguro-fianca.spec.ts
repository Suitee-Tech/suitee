import { test, expect } from '@playwright/test';
import {
  createTestUser,
  createProperty,
  createLead,
  createDeal,
  createBroker,
  createContract,
  signContract,
  setBundledItems,
  generateCharges,
  apiRequest,
  data,
  type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 6 — Locação residencial com seguro-fiança e administração mensal.
// Patrícia (proprietária, Atibaia) aluga para Vanessa. Pacote mensal 4.010
// (aluguel 3.200 + condomínio 650 + IPTU 160). Admin fee 8% (256). Repasse
// líquido 2.944. Intermediação = 1 aluguel.
test.describe.serial('Cenário 6 — Locação com seguro-fiança e administração', () => {
  let user = {} as TestUser;
  let propertyId = '';
  let ownerId = '';
  let tenantId = '';
  let dealId = '';
  let contractId = '';
  let chargeConfigId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;

    await createBroker(request, user.token, {
      id: acc,
      name: 'Corretor Locação',
      role: 'corretor',
      email: 'locacao@test.com',
    });

    ownerId = (await createLead(request, user.token, {
      name: 'Patrícia Gomes Figueiredo',
      email: 'patricia.figueiredo@example.com',
      phone: '11900001002',
      source: 'MANUAL',
      role: 'owner',
      status: 'CONTACTED',
      qualification: { cpf: '928.766.018-26', document: '92876601826' },
    })).id;

    tenantId = (await createLead(request, user.token, {
      name: 'Vanessa Rodrigues Melo',
      email: 'vanessa.melo@example.com',
      phone: '11900001016',
      source: 'WEBSITE',
      role: 'tenant',
      status: 'NEW',
      property_interest: {
        type: 'APARTMENT',
        preferred_location: 'Atibaia',
        price_range: { min: 0, max: 4500 },
        features: { bedrooms: 2, parking: 2 },
      },
    })).id;

    const property = await createProperty(request, user.token, {
      title: 'Apartamento Alameda dos Ipês 72, Vila Santista, Atibaia/SP',
      description: '2 dorm, 78m², varanda, 2 vagas',
      status: 'published',
      publication_status: 'published',
      property_type: 'apartment',
      listing_type: 'rent',
      condition: 'used',
      address: {
        street: 'Alameda dos Ipês',
        number: '72',
        neighborhood: 'Vila Santista',
        city: 'Atibaia',
        state: 'SP',
        state_code: 'SP',
        postal_code: '12941000',
        country: 'Brasil',
        country_code: 'BR',
      },
      pricing: {
        rent_price: { original_amount: 3200, current_amount: 3200, currency: 'BRL' },
        condominium_fee: { original_amount: 650, current_amount: 650, currency: 'BRL' },
        property_tax: { original_amount: 160, current_amount: 160, currency: 'BRL' },
      },
      areas: { built_area_m2: 78 },
      features: { bedrooms: 2, bathrooms: 2, parking_spaces: 2 },
      owner: { id: ownerId, type: 'person', percentage: 100 },
      broker: { id: acc },
      capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['rent'],
    });
    propertyId = property.id;

    const deal = await createDeal(request, user.token, {
      type: 'RENT',
      property_id: propertyId,
      owner_id: ownerId,
      customer_id: tenantId,
      broker_id: acc,
      value: 3200,
      customer_name: 'Vanessa Rodrigues Melo',
      customer_email: 'vanessa.melo@example.com',
      customer_role: 'locatario',
      owner_name: 'Patrícia Gomes Figueiredo',
      owner_email: 'patricia.figueiredo@example.com',
      owner_document: '92876601826',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;

    const start = new Date();
    start.setUTCMonth(start.getUTCMonth() + 1, 1);
    start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 30);

    const contract = await createContract(request, user.token, {
      deal_id: dealId,
      type: 'locacao',
      content: 'Contrato de locação residencial com seguro-fiança',
      value: 3200,
      start_date: start.toISOString(),
      end_date: end.toISOString(),
      late_fee_pct: 2,
      monthly_interest_pct: 1,
      signatories: [
        { id: ownerId, name: 'Patrícia Gomes Figueiredo', email: 'patricia.figueiredo@example.com', role: 'locador' },
        { id: tenantId, name: 'Vanessa Rodrigues Melo', email: 'vanessa.melo@example.com', role: 'locatario' },
      ],
    });
    contractId = contract.id;

    await signContract(request, user.token, contractId, { signatory_id: ownerId, signature: 'assinatura-locador' });
    await signContract(request, user.token, contractId, { signatory_id: tenantId, signature: 'assinatura-locatario' });

    // Cria a configuração de cobrança recorrente explicitamente (tenant_party_id = lead do inquilino).
    const cfg = await data<{ config: { id: string } }>(
      await apiRequest(request, 'POST', '/rental-charge-configs', user.token, {
        contract_id: contractId,
        tenant_party_id: tenantId,
        owner_id: ownerId,
        property_id: propertyId,
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        first_charge_date: new Date(start.getTime() + 9 * 86400_000).toISOString(),
        first_charge_type: 'same_month_pro_rata',
        default_due_day: 10,
        monthly_amount: 3200,
      }),
    );
    chargeConfigId = cfg.config.id;
    if (!chargeConfigId) throw new Error('rental charge config not created');
  });

  test('locação ativa com cobrança mensal e encargos (condomínio, IPTU, admin, seguro)', async ({ page, request }) => {
    await setBundledItems(request, user.token, chargeConfigId, [
      { key: 'condominio', description: 'Condomínio', amount_cents: 65000, enabled: true },
      { key: 'iptu', description: 'IPTU', amount_cents: 16000, enabled: true },
      { key: 'admin_fee', description: 'Taxa de administração', amount_cents: 25600, enabled: true },
      { key: 'seguro_fianca', description: 'Seguro-fiança', amount_cents: 0, enabled: true },
    ]);
    const gen = await generateCharges(request, user.token, chargeConfigId);
    expect(gen.charges_created).toBeGreaterThan(0);

    await loginViaUI(page, user.email);
    await gotoApp(page, '/locacao');
    await expect(page.getByText('Vanessa Rodrigues Melo', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c06-locacao.png', fullPage: true });

    await gotoApp(page, '/financeiro/cobrancas');
    await expect(page.getByText('Aluguel + Encargos', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c06-cobrancas.png', fullPage: true });
  });
});
