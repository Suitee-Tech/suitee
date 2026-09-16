import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, createContract,
  signContract, createRentalChargeConfig, setBundledItems, generateCharges, apiRequest, data, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 8 — Locação com caução em dinheiro. Helena (Atibaia) — Vanessa.
// Caução = 3 aluguéis = 10.050, registrada e vinculada ao contrato.
test.describe.serial('Cenário 8 — Locação com caução em dinheiro', () => {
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
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    ownerId = (await createLead(request, user.token, {
      name: 'Helena Martins Costa', email: 'helena.costa@example.com', phone: '11900001019',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    })).id;
    tenantId = (await createLead(request, user.token, {
      name: 'Vanessa Rodrigues Melo', email: 'vanessa.melo@example.com', phone: '11900001016',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
      property_interest: { type: 'APARTMENT', preferred_location: 'Atibaia', price_range: { min: 0, max: 4500 }, features: { bedrooms: 2, parking: 2 } },
    })).id;

    const property = await createProperty(request, user.token, {
      title: 'Apartamento Rua das Magnólias 245, Jardim Paulista, Atibaia/SP',
      description: '2 dorm, 1 suíte, 78m², 2 vagas',
      status: 'published', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Rua das Magnólias', number: '245', neighborhood: 'Jardim Paulista', city: 'Atibaia', state: 'SP', state_code: 'SP', postal_code: '12947000', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 3350, current_amount: 3350, currency: 'BRL' }, condominium_fee: { original_amount: 720, current_amount: 720, currency: 'BRL' }, property_tax: { original_amount: 185, current_amount: 185, currency: 'BRL' } },
      areas: { built_area_m2: 78 },
      features: { bedrooms: 2, suites: 1, bathrooms: 2, parking_spaces: 2 },
      owner: { id: ownerId, type: 'person', percentage: 100 },
      broker: { id: acc }, capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['rent'],
    });
    propertyId = property.id;

    const deal = await createDeal(request, user.token, {
      type: 'RENT', property_id: propertyId, owner_id: ownerId, customer_id: tenantId,
      broker_id: acc, value: 3350, customer_name: 'Vanessa Rodrigues Melo', customer_role: 'locatario',
      owner_name: 'Helena Martins Costa',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;

    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 30);
    const contract = await createContract(request, user.token, {
      deal_id: dealId, type: 'locacao', content: 'Locação com caução em dinheiro', value: 3350,
      start_date: start.toISOString(), end_date: end.toISOString(),
      security_deposit: 10050,
      signatories: [
        { id: ownerId, name: 'Helena Martins Costa', email: 'helena.costa@example.com', role: 'locador' },
        { id: tenantId, name: 'Vanessa Rodrigues Melo', email: 'vanessa.melo@example.com', role: 'locatario' },
      ],
    });
    contractId = contract.id;
    await signContract(request, user.token, contractId, { signatory_id: ownerId, signature: 's1' });
    await signContract(request, user.token, contractId, { signatory_id: tenantId, signature: 's2' });

    const cfg = await data<{ config: { id: string } }>(
      await apiRequest(request, 'POST', '/rental-charge-configs', user.token, {
        contract_id: contractId, tenant_party_id: tenantId, owner_id: ownerId, property_id: propertyId,
        start_date: start.toISOString(), end_date: end.toISOString(),
        first_charge_date: new Date(start.getTime() + 9 * 86400_000).toISOString(),
        first_charge_type: 'same_month_pro_rata', default_due_day: 10, monthly_amount: 3350,
      }),
    );
    chargeConfigId = cfg.config.id;
    await setBundledItems(request, user.token, chargeConfigId, [
      { key: 'condominio', description: 'Condomínio', amount_cents: 72000, enabled: true },
      { key: 'iptu', description: 'IPTU', amount_cents: 18500, enabled: true },
    ]);
    await generateCharges(request, user.token, chargeConfigId);
  });

  test('locação com caução registrada', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/locacao');
    await expect(page.getByText('Vanessa Rodrigues Melo', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c08-locacao-caucao.png', fullPage: true });
  });
});
