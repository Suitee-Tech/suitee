import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, addProposal, createBroker, createContract,
  signContract, apiRequest, data, expectOk, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 14 — Proprietário decide vender imóvel ocupado e o locatário recebe
// preferência. Patrícia (Alameda dos Ipês, 72) — imóvel locado para Vanessa.
// Cadastrada nova intenção de venda (720k) sem excluir a locação; locatária
// renuncia; terceiro comprador oferece 700k.
test.describe.serial('Cenário 14 — Venda de imóvel ocupado', () => {
  let user = {} as TestUser;
  let propertyId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Patrícia Gomes Figueiredo', email: 'patricia.figueiredo@example.com', phone: '11900001002',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const tenant = await createLead(request, user.token, {
      name: 'Vanessa Rodrigues Melo', email: 'vanessa.melo@example.com', phone: '11900001016',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
    });
    const thirdBuyer = await createLead(request, user.token, {
      name: 'Terceiro Comprador', email: 'terceiro@example.com', phone: '11900001040',
      source: 'WEBSITE', role: 'buyer', status: 'NEW',
      property_interest: { type: 'APARTMENT', preferred_location: 'Atibaia', price_range: { min: 0, max: 720000 }, features: { bedrooms: 2 } },
    });

    const property = await createProperty(request, user.token, {
      title: 'Apartamento Alameda dos Ipês 72, Vila Santista, Atibaia/SP',
      description: '2 dorm, 78m², 2 vagas',
      status: 'rented', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Alameda dos Ipês', number: '72', neighborhood: 'Vila Santista', city: 'Atibaia', state: 'SP', state_code: 'SP', postal_code: '12941902', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 3200, current_amount: 3200, currency: 'BRL' } },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc }, available_for: ['rent', 'sale'],
    });
    propertyId = property.id;

    // Locação ativa
    const rentDeal = await createDeal(request, user.token, {
      type: 'RENT', property_id: propertyId, owner_id: owner.id, customer_id: tenant.id,
      broker_id: acc, value: 3200, customer_name: 'Vanessa Rodrigues Melo', customer_role: 'locatario',
      owner_name: 'Patrícia Gomes Figueiredo',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 30);
    const rentContract = await createContract(request, user.token, {
      deal_id: rentDeal.id, type: 'locacao', content: 'Locação vigente (imóvel ocupado)', value: 3200,
      start_date: start.toISOString(), end_date: end.toISOString(),
      signatories: [
        { id: owner.id, name: 'Patrícia Gomes Figueiredo', email: 'patricia.figueiredo@example.com', role: 'locador' },
        { id: tenant.id, name: 'Vanessa Rodrigues Melo', email: 'vanessa.melo@example.com', role: 'locatario' },
      ],
    });
    await signContract(request, user.token, rentContract.id, { signatory_id: owner.id, signature: 's1' });
    await signContract(request, user.token, rentContract.id, { signatory_id: tenant.id, signature: 's2' });

    // Venda do imóvel ocupado (nova intenção comercial — mesma propriedade)
    const saleDeal = await createDeal(request, user.token, {
      type: 'SALE', property_id: propertyId, owner_id: owner.id, customer_id: thirdBuyer.id,
      broker_id: acc, value: 700000, customer_name: 'Terceiro Comprador', customer_role: 'comprador',
      owner_name: 'Patrícia Gomes Figueiredo',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    await addProposal(request, user.token, saleDeal.id, { value: 700000, payment_method: 'financiamento' });
  });

  test('imóvel com locação ativa e nova intenção de venda', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/esteira');
    await expect(page.getByText('Terceiro Comprador', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c14-venda-ocupado.png', fullPage: true });
  });
});
