import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, createContract,
  signContract, createRentalChargeConfig, generateCharges, apiRequest, data, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp, acceptPrivacyIfPresent, PASSWORD } from './support/helpers';

test.describe('Screenshots com cabeçalhos de grupo', () => {
  let user = {} as TestUser;

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });
    const owner = await createLead(request, user.token, { name: 'Owner Grupo', email: 'og@t.com', phone: '11900001002', source: 'MANUAL', role: 'owner', status: 'CONTACTED' });
    const tenant = await createLead(request, user.token, { name: 'Tenant Grupo', email: 'tg@t.com', phone: '11900001003', source: 'WEBSITE', role: 'tenant', status: 'NEW' });
    const property = await createProperty(request, user.token, {
      title: 'Apartamento Av Paulista', status: 'published', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Av Paulista', number: '1000', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', state_code: 'SP', postal_code: '01310100', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 3000, current_amount: 3000, currency: 'BRL' } },
      owner: { id: owner.id, type: 'person', percentage: 100 }, broker: { id: acc }, available_for: ['rent'],
    });
    const deal = await createDeal(request, user.token, { type: 'RENT', property_id: property.id, owner_id: owner.id, customer_id: tenant.id, broker_id: acc, value: 3000, customer_name: 'Tenant Grupo', owner_name: 'Owner Grupo', broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }] });
    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCFullYear(end.getUTCFullYear() + 1);
    const contract = await createContract(request, user.token, { deal_id: deal.id, type: 'locacao', content: 'loc', value: 3000, start_date: start.toISOString(), end_date: end.toISOString(), signatories: [ { id: owner.id, name: 'Owner Grupo', email: 'og@t.com', role: 'locador' }, { id: tenant.id, name: 'Tenant Grupo', email: 'tg@t.com', role: 'locatario' } ] });
    await signContract(request, user.token, contract.id, { signatory_id: owner.id, signature: 's1' });
    await signContract(request, user.token, contract.id, { signatory_id: tenant.id, signature: 's2' });
    const cfg = await data<{ config: { id: string } }>(await apiRequest(request, 'POST', '/rental-charge-configs', user.token, { contract_id: contract.id, tenant_party_id: tenant.id, owner_id: owner.id, property_id: property.id, start_date: start.toISOString(), end_date: end.toISOString(), first_charge_date: start.toISOString(), first_charge_type: 'same_month_pro_rata', default_due_day: 10, monthly_amount: 3000 }));
    await generateCharges(request, user.token, cfg.config.id);

    const charges = await data<{ id: string; total_amount: number }[]>(await apiRequest(request, 'GET', `/charges?contract_id=${contract.id}`, user.token));
    const first = charges[0];
    await request.post(`http://localhost:8080/api/v1/charges/${first.id}/reconcile-manual`, {
      headers: { Authorization: `Bearer ${user.token}`, 'Idempotency-Key': `rk-${first.id}` },
      data: { paid_at: new Date().toISOString(), paid_amount: first.total_amount, payment_method: 'pix', proof_url: 'https://x.example/c.pdf' },
    });

    await apiRequest(request, 'POST', '/transfers', user.token, {
      contract_id: contract.id, owner_id: owner.id, property_id: property.id,
      reference_month: new Date(start.getTime() + 6 * 86400_000).toISOString().slice(0, 7),
      gross_rent: 3000, admin_fee_percent: 8,
    });
    await apiRequest(request, 'POST', '/transfers', user.token, {
      contract_id: contract.id, owner_id: owner.id, property_id: property.id,
      reference_month: new Date(start.getTime() + 12 * 86400_000).toISOString().slice(0, 7),
      gross_rent: 3000, admin_fee_percent: 8,
    });
  });

  test('screenshot da tabela de Repasses', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/financeiro/repasses');
    await expect(page.getByText(/A vencer|Em atraso|Concluídas/).first()).toBeVisible();
    await page.waitForTimeout(600);
    const table = page.locator('table').first();
    await expect(table).toBeVisible();
    await table.screenshot({ path: 'test-results/cariri/verif-grupos-repasses.png' });
  });

  test('screenshot da tabela de Lançamentos', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/financeiro/lancamentos');
    // O modal de privacidade pode aparecer após o carregamento dos dados.
    await page.waitForTimeout(2500);
    await acceptPrivacyIfPresent(page);
    // A tabela plana (com cabeçalhos de grupo) aparece na aba "Livro".
    await page.getByRole('tab', { name: /Livro/ }).click();
    await expect(page.getByText(/A vencer|Em atraso|Concluídas/).first()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'test-results/cariri/verif-grupos-lancamentos.png', fullPage: true });
  });
});
