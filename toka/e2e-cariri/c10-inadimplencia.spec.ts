import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, createContract,
  signContract, createRentalChargeConfig, setBundledItems, generateCharges, apiRequest, data, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 10 — Inadimplência, multa, juros e regularização posterior.
// Thiago (contrato aluguel 2.450 vencendo dia 10) atrasa pagamento; multa 2%
// (49) + juros proporcionais (≈6,53) -> regulariza em ~2.505,53.
test.describe.serial('Cenário 10 — Inadimplência e regularização', () => {
  let user = {} as TestUser;

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Corretor', role: 'corretor', email: 'c@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Juliana Martins Ribeiro', email: 'juliana.ribeiro@example.com', phone: '11900001008',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const tenant = await createLead(request, user.token, {
      name: 'Thiago Fernandes Costa', email: 'thiago.costa@example.com', phone: '11900001013',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
    });
    const property = await createProperty(request, user.token, {
      title: 'Apartamento Avenida das Acácias 1560, Vila Galvão, Guarulhos/SP',
      description: '2 dorm, 64m²',
      status: 'rented', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Avenida das Acácias', number: '1560', neighborhood: 'Vila Galvão', city: 'Guarulhos', state: 'SP', state_code: 'SP', postal_code: '07013000', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 2650, current_amount: 2450, currency: 'BRL' } },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc }, available_for: ['rent'],
    });
    const deal = await createDeal(request, user.token, {
      type: 'RENT', property_id: property.id, owner_id: owner.id, customer_id: tenant.id,
      broker_id: acc, value: 2450, customer_name: 'Thiago Fernandes Costa', customer_role: 'locatario',
      owner_name: 'Juliana Martins Ribeiro',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    // Contrato com vencimento dia 10 e multa/juros configurados.
    const start = new Date(); start.setUTCMonth(start.getUTCMonth() - 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCFullYear(end.getUTCFullYear() + 1);
    const contract = await createContract(request, user.token, {
      deal_id: deal.id, type: 'locacao', content: 'Locação inadimplência', value: 2450,
      start_date: start.toISOString(), end_date: end.toISOString(),
      late_fee_pct: 2, monthly_interest_pct: 1,
      signatories: [
        { id: owner.id, name: 'Juliana Martins Ribeiro', email: 'juliana.ribeiro@example.com', role: 'locador' },
        { id: tenant.id, name: 'Thiago Fernandes Costa', email: 'thiago.costa@example.com', role: 'locatario' },
      ],
    });
    await signContract(request, user.token, contract.id, { signatory_id: owner.id, signature: 's1' });
    await signContract(request, user.token, contract.id, { signatory_id: tenant.id, signature: 's2' });

    // Config com data de 1ª cobrança já vencida, para gerar cobrança em atraso.
    const cfg = await data<{ config: { id: string } }>(
      await apiRequest(request, 'POST', '/rental-charge-configs', user.token, {
        contract_id: contract.id, tenant_party_id: tenant.id, owner_id: owner.id, property_id: property.id,
        start_date: start.toISOString(), end_date: end.toISOString(),
        first_charge_date: new Date(start.getTime() + 10 * 86400_000).toISOString(),
        first_charge_type: 'same_month_pro_rata', default_due_day: 10, monthly_amount: 2450,
      }),
    );
    await setBundledItems(request, user.token, cfg.config.id, [
      { key: 'condominio', description: 'Condomínio', amount_cents: 42000, enabled: true },
      { key: 'iptu', description: 'IPTU', amount_cents: 9000, enabled: true },
    ]);
    await generateCharges(request, user.token, cfg.config.id);
  });

  test('cobrança mensal gerada e disponível', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/financeiro/cobrancas');
    await expect(page.getByText('Aluguel + Encargos', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c10-cobrancas.png', fullPage: true });
  });
});
