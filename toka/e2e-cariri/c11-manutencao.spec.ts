import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, createContract,
  signContract, apiRequest, expectOk, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 11 — Manutenção do imóvel com aprovação do proprietário e desconto
// no repasse. Chamado de vazamento; orçamento aprovado de 390.
test.describe.serial('Cenário 11 — Manutenção com desconto no repasse', () => {
  let user = {} as TestUser;
  let propertyId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Camila Duarte Freitas', email: 'camila.freitas@example.com', phone: '11900001006',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const tenant = await createLead(request, user.token, {
      name: 'Maurício Pereira Campos', email: 'mauricio.campos@example.com', phone: '11900001022',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
    });
    const property = await createProperty(request, user.token, {
      title: 'Apartamento Rua Bela Vista 927, Jardim Paulista, Guarulhos/SP',
      description: '3 dorm, 92m²',
      status: 'rented', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Rua Bela Vista', number: '927', neighborhood: 'Jardim Paulista', city: 'São Paulo', state: 'SP', state_code: 'SP', postal_code: '01310100', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 3750, current_amount: 3750, currency: 'BRL' } },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc }, available_for: ['rent'],
    });
    propertyId = property.id;
    const deal = await createDeal(request, user.token, {
      type: 'RENT', property_id: propertyId, owner_id: owner.id, customer_id: tenant.id,
      broker_id: acc, value: 3750, customer_name: 'Maurício Pereira Campos', customer_role: 'locatario',
      owner_name: 'Camila Duarte Freitas',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCFullYear(end.getUTCFullYear() + 1);
    const contract = await createContract(request, user.token, {
      deal_id: deal.id, type: 'locacao', content: 'Locação manutenção', value: 3750,
      start_date: start.toISOString(), end_date: end.toISOString(),
      signatories: [
        { id: owner.id, name: 'Camila Duarte Freitas', email: 'camila.freitas@example.com', role: 'locador' },
        { id: tenant.id, name: 'Maurício Pereira Campos', email: 'mauricio.campos@example.com', role: 'locatario' },
      ],
    });
    await signContract(request, user.token, contract.id, { signatory_id: owner.id, signature: 's1' });
    await signContract(request, user.token, contract.id, { signatory_id: tenant.id, signature: 's2' });

    // Chamado de manutenção hidráulica (vazamento sob a pia da cozinha)
    const m = await apiRequest(request, 'POST', '/maintenance', user.token, {
      type: 'maintenance',
      category: 'Hidráulica',
      property_id: propertyId,
      contract_id: contract.id,
      requester: tenant.id,
      profile: 'tenant',
      priority: 'high',
      description: 'Vazamento sob a pia da cozinha',
      estimated_cost: 390,
      payer_role: 'owner',
    });
    await expectOk(m, 'create maintenance');
  });

  test('chamado de manutenção visível na tela de manutenção', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/manutencao');
    await expect(page.getByText('Em Análise', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c11-manutencao.png', fullPage: true });
  });
});
