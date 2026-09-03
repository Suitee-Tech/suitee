import { test, expect } from '@playwright/test';
import {
  createTestUser,
  createProperty,
  createLead,
  createDeal,
  addProposal,
  createBroker,
  apiRequest,
  data,
  type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 5 — Financiamento recusado, cancelamento da primeira proposta e
// reabertura do imóvel. Roberto (Mairiporã) vende para Felipe (crédito recusado
// -> negócio perdido) e depois para Leandro (concluído).
test.describe.serial('Cenário 5 — Crédito recusado e reabertura', () => {
  let user = {} as TestUser;
  let propertyId = '';
  let dealLostId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Roberto Almeida Campos', email: 'roberto.campos@example.com', phone: '11900001007',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const felipe = await createLead(request, user.token, {
      name: 'Felipe Azevedo Martins', email: 'felipe.azevedo@example.com', phone: '11900001020',
      source: 'WEBSITE', role: 'buyer', status: 'NEW',
    });
    const leandro = await createLead(request, user.token, {
      name: 'Leandro Batista Gomes', email: 'leandro.gomes@example.com', phone: '11900001021',
      source: 'WEBSITE', role: 'buyer', status: 'NEW',
    });

    const property = await createProperty(request, user.token, {
      title: 'Sobrado Rua dos Manacás 204, Jardim Imperial, Mairiporã/SP',
      description: '240m², 3 suítes, 2 vagas',
      status: 'published', publication_status: 'published',
      property_type: 'house', listing_type: 'sale', condition: 'used',
      address: { street: 'Rua dos Manacás', number: '204', neighborhood: 'Jardim Imperial', city: 'Mairiporã', state: 'SP', state_code: 'SP', postal_code: '07600907', country: 'Brasil', country_code: 'BR' },
      pricing: { sale_price: { original_amount: 1450000, current_amount: 1450000, currency: 'BRL' } },
      areas: { built_area_m2: 240 },
      features: { bedrooms: 3, suites: 3, parking_spaces: 2 },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc },
      capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['sale'],
    });
    propertyId = property.id;

    // 1º negócio (Felipe) — proposta 1.380.000 com financiamento
    const deal1 = await createDeal(request, user.token, {
      type: 'SALE', property_id: propertyId, owner_id: owner.id, customer_id: felipe.id,
      broker_id: acc, value: 1380000, customer_name: 'Felipe Azevedo Martins', owner_name: 'Roberto Almeida Campos',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealLostId = deal1.id;
    await addProposal(request, user.token, dealLostId, { value: 1380000, payment_method: 'financiamento', down_payment: 280000 });

    // Financiamento recusado -> negócio perdido
    const lostRes = await apiRequest(request, 'PATCH', `/deals/${dealLostId}/status`, user.token, {
      status: 'LOST', notes: 'Crédito não aprovado — banco reduziu limite financiável',
    });
    expect(lostRes.ok()).toBeTruthy();

    // Imóvel volta a Disponível
    const reopen = await apiRequest(request, 'PUT', `/properties/${propertyId}`, user.token, {
      title: 'Sobrado Rua dos Manacás 204, Jardim Imperial, Mairiporã/SP',
      status: 'available', publication_status: 'published',
      property_type: 'house', listing_type: 'sale', condition: 'used',
      address: { street: 'Rua dos Manacás', number: '204', neighborhood: 'Jardim Imperial', city: 'Mairiporã', state: 'SP', state_code: 'SP', postal_code: '07600907', country: 'Brasil', country_code: 'BR' },
      pricing: { sale_price: { original_amount: 1450000, current_amount: 1410000, currency: 'BRL' } },
      areas: { built_area_m2: 240 },
      features: { bedrooms: 3, suites: 3, parking_spaces: 2 },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc },
      available_for: ['sale'],
    });
    expect(reopen.ok()).toBeTruthy();

    // 2º negócio (Leandro) — aprovado e concluído
    const deal2 = await createDeal(request, user.token, {
      type: 'SALE', property_id: propertyId, owner_id: owner.id, customer_id: leandro.id,
      broker_id: acc, value: 1410000, customer_name: 'Leandro Batista Gomes', owner_name: 'Roberto Almeida Campos',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    await addProposal(request, user.token, deal2.id, { value: 1410000, payment_method: 'financiamento', down_payment: 564000 });
  });

  test('negócio perdido, imóvel reaberto e novo negócio', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/esteira');
    await expect(page.getByText('Felipe Azevedo Martins', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c05-esteira-perdido.png', fullPage: true });
  });
});
