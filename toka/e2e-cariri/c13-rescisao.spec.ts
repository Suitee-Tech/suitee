import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, createContract,
  signContract, apiRequest, expectOk, data, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 13 — Rescisão antecipada, vistoria final e compensação da caução.
// Vanessa (contrato 30 meses, caução 10.050) encerra antecipado com multa
// proporcional, reparos e água, resultando em devolução de 865.
test.describe.serial('Cenário 13 — Rescisão antecipada e caução', () => {
  let user = {} as TestUser;
  let contractId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Helena Martins Costa', email: 'helena.costa@example.com', phone: '11900001019',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const tenant = await createLead(request, user.token, {
      name: 'Vanessa Rodrigues Melo', email: 'vanessa.melo@example.com', phone: '11900001016',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
    });
    const property = await createProperty(request, user.token, {
      title: 'Apartamento Rua das Magnólias 245, Jardim Paulista, Atibaia/SP',
      description: '2 dorm, 1 suíte, 78m²',
      status: 'published', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Rua das Magnólias', number: '245', neighborhood: 'Jardim Paulista', city: 'Atibaia', state: 'SP', state_code: 'SP', postal_code: '12947921', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 3350, current_amount: 3350, currency: 'BRL' } },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc }, available_for: ['rent'],
    });
    const deal = await createDeal(request, user.token, {
      type: 'RENT', property_id: property.id, owner_id: owner.id, customer_id: tenant.id,
      broker_id: acc, value: 3350, customer_name: 'Vanessa Rodrigues Melo', customer_role: 'locatario',
      owner_name: 'Helena Martins Costa',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 30);
    const contract = await createContract(request, user.token, {
      deal_id: deal.id, type: 'locacao', content: 'Locação com rescisão', value: 3350,
      start_date: start.toISOString(), end_date: end.toISOString(),
      security_deposit: 10050,
      signatories: [
        { id: owner.id, name: 'Helena Martins Costa', email: 'helena.costa@example.com', role: 'locador' },
        { id: tenant.id, name: 'Vanessa Rodrigues Melo', email: 'vanessa.melo@example.com', role: 'locatario' },
      ],
    });
    contractId = contract.id;
    await signContract(request, user.token, contractId, { signatory_id: owner.id, signature: 's1' });
    await signContract(request, user.token, contractId, { signatory_id: tenant.id, signature: 's2' });

    // Rescisão antecipada: multa proporcional 7.705 + reparos 1.350 + água 130.
    // Caução 10.050 - 7.705 - 1.350 - 130 = 865 a devolver.
    const term = await apiRequest(request, 'POST', `/contracts/${contractId}/terminate`, user.token, {
      reason: 'Mudança de cidade — rescisão antecipada (23 meses restantes de 30)',
      early_termination_fee: 7705,
      security_deposit_deductions: 1480,
      security_deposit_return: 865,
    });
    await expectOk(term, 'terminate contract');
  });

  test('contrato encerrado com acerto da caução', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/contratos');
    await expect(page.getByText('Encerrado', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c13-rescisao.png', fullPage: true });
  });
});
