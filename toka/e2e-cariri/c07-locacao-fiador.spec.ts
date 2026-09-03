import { test, expect } from '@playwright/test';
import {
  createTestUser,
  createProperty,
  createLead,
  createDeal,
  addProposal,
  createBroker,
  createContract,
  signContract,
  createRentalChargeConfig,
  setBundledItems,
  generateCharges,
  apiRequest,
  data,
  type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 7 — Locação com negociação de aluguel e fiador.
// Juliana (Guarulhos) aluga para Thiago. Aluguel fechado em 2.450 (contraproposta).
// Fiador (garantidor) assina junto (3 signatários).
test.describe.serial('Cenário 7 — Locação com fiador', () => {
  let user = {} as TestUser;
  let propertyId = '';
  let ownerId = '';
  let tenantId = '';
  let dealId = '';
  let contractId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    ownerId = (await createLead(request, user.token, {
      name: 'Juliana Martins Ribeiro', email: 'juliana.ribeiro@example.com', phone: '11900001008',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    })).id;
    tenantId = (await createLead(request, user.token, {
      name: 'Thiago Fernandes Costa', email: 'thiago.costa@example.com', phone: '11900001013',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
      property_interest: { type: 'APARTMENT', preferred_location: 'Guarulhos', price_range: { min: 0, max: 3000 }, features: { bedrooms: 2 } },
    })).id;
    const fiadorId = (await createLead(request, user.token, {
      name: 'Fiador de Thiago', email: 'fiador@example.com', phone: '11900001014',
      source: 'REFERRAL', role: 'guarantor', status: 'NEW',
    })).id;

    const property = await createProperty(request, user.token, {
      title: 'Apartamento Avenida das Acácias 1560, Vila Galvão, Guarulhos/SP',
      description: '2 dorm, 64m²',
      status: 'published', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Avenida das Acácias', number: '1560', neighborhood: 'Vila Galvão', city: 'Guarulhos', state: 'SP', state_code: 'SP', postal_code: '07013000', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 2650, current_amount: 2450, currency: 'BRL' }, condominium_fee: { original_amount: 420, current_amount: 420, currency: 'BRL' }, property_tax: { original_amount: 90, current_amount: 90, currency: 'BRL' } },
      areas: { built_area_m2: 64 },
      features: { bedrooms: 2, bathrooms: 2, parking_spaces: 1 },
      owner: { id: ownerId, type: 'person', percentage: 100 },
      broker: { id: acc }, capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['rent'],
    });
    propertyId = property.id;

    const deal = await createDeal(request, user.token, {
      type: 'RENT', property_id: propertyId, owner_id: ownerId, customer_id: tenantId,
      broker_id: acc, value: 2450, customer_name: 'Thiago Fernandes Costa', customer_role: 'locatario',
      owner_name: 'Juliana Martins Ribeiro', owner_document: '21870419561',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;

    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 12);
    const contract = await createContract(request, user.token, {
      deal_id: dealId, type: 'locacao', content: 'Locação com fiador', value: 2450,
      start_date: start.toISOString(), end_date: end.toISOString(),
      late_fee_pct: 2, monthly_interest_pct: 1,
      signatories: [
        { id: ownerId, name: 'Juliana Martins Ribeiro', email: 'juliana.ribeiro@example.com', role: 'locador' },
        { id: tenantId, name: 'Thiago Fernandes Costa', email: 'thiago.costa@example.com', role: 'locatario' },
        { id: fiadorId, name: 'Fiador de Thiago', email: 'fiador@example.com', role: 'fiador' },
      ],
    });
    contractId = contract.id;

    await signContract(request, user.token, contractId, { signatory_id: ownerId, signature: 's1' });
    await signContract(request, user.token, contractId, { signatory_id: tenantId, signature: 's2' });
    await signContract(request, user.token, contractId, { signatory_id: fiadorId, signature: 's3' });

    const cfg = await data<{ config: { id: string } }>(
      await apiRequest(request, 'POST', '/rental-charge-configs', user.token, {
        contract_id: contractId, tenant_party_id: tenantId, owner_id: ownerId, property_id: propertyId,
        start_date: start.toISOString(), end_date: end.toISOString(),
        first_charge_date: new Date(start.getTime() + 4 * 86400_000).toISOString(),
        first_charge_type: 'same_month_pro_rata', default_due_day: 10, monthly_amount: 2450,
      }),
    );
    await setBundledItems(request, user.token, cfg.config.id, [
      { key: 'condominio', description: 'Condomínio', amount_cents: 42000, enabled: true },
      { key: 'iptu', description: 'IPTU', amount_cents: 9000, enabled: true },
    ]);
    await generateCharges(request, user.token, cfg.config.id);
  });

  test('locação com fiador e múltiplos signatários', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/locacao');
    await expect(page.getByText('Thiago Fernandes Costa', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c07-locacao-fiador.png', fullPage: true });
  });
});
