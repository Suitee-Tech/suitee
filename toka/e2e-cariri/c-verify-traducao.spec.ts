import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, addProposal, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Verificação da tradução dos rótulos de classificação econômica na esteira
// (Contas a receber / Repasse ao proprietário / Comissão a pagar / Receita da
// imobiliária) nas abas "Assinatura" e "Financeiro".
test.describe.serial('Tradução dos rótulos econômicos na esteira', () => {
  let user = {} as TestUser;
  let dealId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Proprietário Tradução', email: 'owner-trad@test.com', phone: '11900001050',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const buyer = await createLead(request, user.token, {
      name: 'Comprador Tradução', email: 'buyer-trad@test.com', phone: '11900001051',
      source: 'WEBSITE', role: 'buyer', status: 'NEW',
    });
    const property = await createProperty(request, user.token, {
      title: 'Imóvel Tradução', status: 'published', publication_status: 'published',
      property_type: 'house', listing_type: 'sale', condition: 'used',
      address: { street: 'Rua T', number: '1', neighborhood: 'N', city: 'Atibaia', state: 'SP', state_code: 'SP', postal_code: '12940000', country: 'Brasil', country_code: 'BR' },
      pricing: { sale_price: { original_amount: 500000, current_amount: 500000, currency: 'BRL' } },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc },
    });
    const deal = await createDeal(request, user.token, {
      type: 'SALE', property_id: property.id, owner_id: owner.id, customer_id: buyer.id,
      broker_id: acc, value: 500000, customer_name: 'Comprador Tradução', owner_name: 'Proprietário Tradução',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;
    await addProposal(request, user.token, dealId, {
      value: 500000, payment_method: 'financiamento', down_payment: 150000,
    });
  });

  test('aba Assinatura mostra rótulos traduzidos', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, `/esteira/deals/${dealId}`);

    // Aba Assinatura (Contrato) — mostra o plano financeiro pré-contrato.
    await page.getByRole('button', { name: 'Assinatura' }).click();
    await expect(page.getByText('Contas a receber', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('accounts_receivable', { exact: false })).toHaveCount(0);
    await page.screenshot({ path: 'test-results/cariri/verif-assinatura.png', fullPage: true });
  });

  test('aba Financeiro mostra rótulos traduzidos', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, `/esteira/deals/${dealId}`);

    await page.getByRole('button', { name: 'Financeiro' }).click();
    await expect(page.getByText('Contas a receber', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('accounts_receivable', { exact: false })).toHaveCount(0);
    await page.screenshot({ path: 'test-results/cariri/verif-financeiro.png', fullPage: true });
  });
});
