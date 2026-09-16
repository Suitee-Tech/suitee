import { test, expect } from '@playwright/test';
import {
  createTestUser,
  createProperty,
  createLead,
  createDeal,
  addProposal,
  createBroker,
  createContract,
  apiRequest,
  expectOk,
  type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 2 — Venda à vista com sinal e quitação na escritura.
// Eduardo (proprietário, Bragança Paulista) vende para Rafael. Sem financiamento.
// Sinal 185k, saldo 1.665k, comissão 5% (Cariri 55.500 / Bernardo 37.000).
test.describe.serial('Cenário 2 — Venda à vista', () => {
  let user = {} as TestUser;
  let propertyId = '';
  let ownerId = '';
  let buyerId = '';
  let dealId = '';
  let contractId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;

    await createBroker(request, user.token, {
      id: acc,
      name: 'Bernardo Geraldo Mendes',
      role: 'corretor',
      email: 'bernardo@test.com',
    });

    const owner = await createLead(request, user.token, {
      name: 'Eduardo César Nogueira',
      email: 'eduardo.nogueira@example.com',
      phone: '11900001003',
      source: 'MANUAL',
      role: 'owner',
      status: 'CONTACTED',
      qualification: { cpf: '645.278.867-11', document: '64527886711' },
    });
    ownerId = owner.id;

    const buyer = await createLead(request, user.token, {
      name: 'Rafael Monteiro Vasconcelos',
      email: 'rafael.vasconcelos@example.com',
      phone: '11900001015',
      source: 'WEBSITE',
      role: 'buyer',
      status: 'NEW',
      property_interest: {
        type: 'HOUSE',
        preferred_location: 'Bragança Paulista',
        price_range: { min: 0, max: 1900000 },
        features: { bedrooms: 4, parking: 2 },
      },
    });
    buyerId = buyer.id;

    const property = await createProperty(request, user.token, {
      title: 'Casa Rua Monte Azul 441, Jardim Floresta, Bragança Paulista/SP',
      description: 'Casa 310m², 4 dorm, piscina, 2 vagas',
      status: 'published',
      publication_status: 'published',
      property_type: 'house',
      listing_type: 'sale',
      condition: 'used',
      address: {
        street: 'Rua Monte Azul',
        number: '441',
        neighborhood: 'Jardim Floresta',
        city: 'Bragança Paulista',
        state: 'SP',
        state_code: 'SP',
        postal_code: '12902000',
        country: 'Brasil',
        country_code: 'BR',
      },
      pricing: { sale_price: { original_amount: 1890000, current_amount: 1850000, currency: 'BRL' } },
      areas: { built_area_m2: 310 },
      features: { bedrooms: 4, bathrooms: 4, suites: 2, parking_spaces: 2 },
      owner: { id: ownerId, type: 'person', percentage: 100 },
      broker: { id: acc },
      capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['sale'],
    });
    propertyId = property.id;

    const deal = await createDeal(request, user.token, {
      type: 'SALE',
      property_id: propertyId,
      owner_id: ownerId,
      customer_id: buyerId,
      broker_id: acc,
      value: 1850000,
      customer_name: 'Rafael Monteiro Vasconcelos',
      customer_email: 'rafael.vasconcelos@example.com',
      customer_role: 'comprador',
      owner_name: 'Eduardo César Nogueira',
      owner_email: 'eduardo.nogueira@example.com',
      owner_document: '64527886711',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;

    await addProposal(request, user.token, dealId, {
      value: 1850000,
      payment_method: 'a_vista',
      down_payment: 185000,
    });

    // Contrato de venda (assinatura -> define a base das cobranças)
    const contract = await createContract(request, user.token, {
      deal_id: dealId,
      type: 'venda',
      content: 'Contrato de compra e venda à vista',
      value: 1850000,
      start_date: new Date().toISOString(),
      signatories: [
        { id: acc, name: 'Eduardo César Nogueira', email: 'eduardo.nogueira@example.com', role: 'vendedor' },
        { id: buyerId, name: 'Rafael Monteiro Vasconcelos', email: 'rafael.vasconcelos@example.com', role: 'comprador' },
      ],
    });
    contractId = contract.id;

    // SINAL (entrada 185k) + SALDO na escritura (1.665k) via plano de venda.
    // O plano materializa a cobrança "Sinal / Entrada" e a "Saldo".
    const saldoDue = new Date(); saldoDue.setUTCDate(saldoDue.getUTCDate() + 45);
    const planRes = await apiRequest(request, 'POST', `/sale-billing-plans/contracts/${contractId}`, user.token, {
      deal_id: dealId,
      buyer_party_id: buyerId,
      owner_id: ownerId,
      property_id: propertyId,
      mode: 'SINGLE',
      total_amount: 1850000,
      down_payment_amount: 185000,
      installment_amount: 0,
      installment_count: 1,
      first_due_date: new Date().toISOString(),
      saldo_amount: 1665000,
      saldo_due_date: saldoDue.toISOString(),
      saldo_description: 'Saldo na assinatura da escritura',
    });
    await expectOk(planRes, 'create sale billing plan (sinal)');
    const planBody = (await planRes.json()) as { data: { down_payment_cents: number; saldo_amount_cents: number }; charges_created: number };
    expect(planBody.charges_created).toBeGreaterThan(0);
    expect(planBody.data.down_payment_cents).toBe(18500000);
    expect(planBody.data.saldo_amount_cents).toBe(166500000);
  });

  test('portfólio, estoque e cobranças refletem a venda à vista', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/imoveis');
    await expect(page.getByText('Rua Monte Azul 441', { exact: false })).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c02-imoveis.png', fullPage: true });

    await gotoApp(page, '/esteira');
    await expect(page.getByText('Rafael Monteiro Vasconcelos', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c02-esteira.png', fullPage: true });

    await gotoApp(page, '/financeiro/cobrancas');
    await expect(page.getByText('Sinal / Entrada', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c02-cobrancas.png', fullPage: true });
  });
});
