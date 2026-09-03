import { test, expect, type APIRequestContext } from '@playwright/test';
import {
  createTestUser,
  createProperty,
  createLead,
  createDeal,
  addProposal,
  createBroker,
  type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp, PASSWORD } from './support/helpers';

// Cenário 1 — Venda financiada com entrada, contraproposta e comissão dividida.
// Marcelo (proprietário) vende casa em Atibaia para Lucas (comprador) com
// financiamento. Nicole capta. Comissão 6% com split Cariri/Nicole.
test.describe.serial('Cenário 1 — Venda financiada', () => {
  let user = {} as TestUser;
  let propertyId = '';
  let ownerId = '';
  let buyerId = '';
  let dealId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;

    // Corretora responsável (Nicole)
    await createBroker(request, user.token, {
      id: acc,
      name: 'Nicole Juliana Rocha',
      role: 'corretor',
      email: 'nicole@test.com',
    });

    // Proprietário
    const owner = await createLead(request, user.token, {
      name: 'Marcelo Henrique Tavares',
      email: 'marcelo.tavares@example.com',
      phone: '11900001001',
      source: 'MANUAL',
      role: 'owner',
      status: 'CONTACTED',
      qualification: { cpf: '586.524.375-64', document: '58652437564' },
    });
    ownerId = owner.id;

    // Comprador com interesse compatível
    const buyer = await createLead(request, user.token, {
      name: 'Lucas Mendes Barros',
      email: 'lucas.barros@example.com',
      phone: '11900001011',
      source: 'WEBSITE',
      role: 'buyer',
      status: 'NEW',
      property_interest: {
        type: 'HOUSE',
        preferred_location: 'Atibaia',
        price_range: { min: 0, max: 1300000 },
        features: { bedrooms: 3, parking: 2 },
      },
    });
    buyerId = buyer.id;

    // Imóvel publicado
    const property = await createProperty(request, user.token, {
      title: 'Casa Rua das Araucárias 318, Jardim Aurora, Atibaia/SP',
      description: 'Casa 185m², 3 dorm, 1 suíte, 2 vagas',
      status: 'published',
      publication_status: 'published',
      property_type: 'house',
      listing_type: 'sale',
      condition: 'used',
      address: {
        street: 'Rua das Araucárias',
        number: '318',
        neighborhood: 'Jardim Aurora',
        city: 'Atibaia',
        state: 'SP',
        state_code: 'SP',
        postal_code: '12940901',
        country: 'Brasil',
        country_code: 'BR',
      },
      pricing: {
        sale_price: { original_amount: 1180000, current_amount: 1180000, currency: 'BRL' },
      },
      areas: { built_area_m2: 185 },
      features: { bedrooms: 3, suites: 1, parking_spaces: 2, bathrooms: 3 },
      owner: { id: ownerId, type: 'person', percentage: 100 },
      broker: { id: acc },
      capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['sale'],
    });
    propertyId = property.id;

    // Negócio (SALE) com participação de comissão (100% corretor)
    const deal = await createDeal(request, user.token, {
      type: 'SALE',
      property_id: propertyId,
      owner_id: ownerId,
      customer_id: buyerId,
      broker_id: acc,
      value: 1145000,
      customer_name: 'Lucas Mendes Barros',
      customer_email: 'lucas.barros@example.com',
      customer_role: 'comprador',
      owner_name: 'Marcelo Henrique Tavares',
      owner_email: 'marcelo.tavares@example.com',
      owner_document: '58652437564',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;

    // Proposta inicial
    await addProposal(request, user.token, dealId, {
      value: 1145000,
      payment_method: 'financiamento',
      down_payment: 343500,
      installments: 360,
    });
  });

  test('funil exibe o negócio criado', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/imoveis');
    await expect(page.getByText('Casa Rua das Araucárias 318', { exact: false })).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c01-imoveis.png', fullPage: true });

    await gotoApp(page, '/esteira');
    await expect(page.getByText('Lucas Mendes Barros', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c01-esteira.png', fullPage: true });
  });
});
