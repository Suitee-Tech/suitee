import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, createContract,
  signContract, apiRequest, data, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 12 — Reajuste anual e renovação da locação. Renata (Piracaia).
// Aluguel 2.100 -> reajuste 4,8% -> 2.200,80.
test.describe.serial('Cenário 12 — Reajuste anual', () => {
  let user = {} as TestUser;
  let contractId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Renata Cristina Moura', email: 'renata.moura@example.com', phone: '11900001004',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const tenant = await createLead(request, user.token, {
      name: 'Inquilino Reajuste', email: 'inquilino12@example.com', phone: '11900001030',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
    });
    const property = await createProperty(request, user.token, {
      title: 'Casa Rua das Palmeiras 128, Centro, Piracaia/SP',
      description: 'Casa centro',
      status: 'published', publication_status: 'published',
      property_type: 'house', listing_type: 'rent', condition: 'used',
      address: { street: 'Rua das Palmeiras', number: '128', neighborhood: 'Centro', city: 'Piracaia', state: 'SP', state_code: 'SP', postal_code: '12971000', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 2100, current_amount: 2100, currency: 'BRL' } },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc }, available_for: ['rent'],
    });
    const deal = await createDeal(request, user.token, {
      type: 'RENT', property_id: property.id, owner_id: owner.id, customer_id: tenant.id,
      broker_id: acc, value: 2100, customer_name: 'Inquilino Reajuste', customer_role: 'locatario',
      owner_name: 'Renata Cristina Moura',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCFullYear(end.getUTCFullYear() + 1);
    const contract = await createContract(request, user.token, {
      deal_id: deal.id, type: 'locacao', content: 'Locação reajuste', value: 2100,
      start_date: start.toISOString(), end_date: end.toISOString(),
      adjust_index: 'IPCA', auto_adjust: true,
      signatories: [
        { id: owner.id, name: 'Renata Cristina Moura', email: 'renata.moura@example.com', role: 'locador' },
        { id: tenant.id, name: 'Inquilino Reajuste', email: 'inquilino12@example.com', role: 'locatario' },
      ],
    });
    contractId = contract.id;
    await signContract(request, user.token, contractId, { signatory_id: owner.id, signature: 's1' });
    await signContract(request, user.token, contractId, { signatory_id: tenant.id, signature: 's2' });

    // Reajuste manual: 2.100 * 1.048 = 2.200,80
    const rr = await apiRequest(request, 'POST', `/contracts/${contractId}/readjust`, user.token, {
      index_name: 'IPCA', index_value: 4.8, new_value: 2200.80, note: 'Reajuste anual de 4,8%',
    });
    expect(rr.ok()).toBeTruthy();
  });

  test('contrato reajustado aparece no sistema', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/contratos');
    await expect(page.getByText('Vigência:', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c12-reajuste.png', fullPage: true });
  });
});
