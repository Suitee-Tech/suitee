import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, addProposal, createBroker,
  createContract, apiRequest, data, expectOk, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 4 — Venda com permuta parcial, dinheiro e financiamento.
// Sérgio (chácara Atibaia) vende para Gustavo. Valor econômico 2.200.000 com
// permuta (apartamento 650k) + dinheiro/sinal 450k + financiamento/saldo 1.100k.
// Verifica o suporte a PERMUTA (troca no plano) e a SINAL (entrada no plano).
test.describe.serial('Cenário 4 — Venda com permuta parcial', () => {
  let user = {} as TestUser;

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;
    await createBroker(request, user.token, { id: acc, name: 'Nelson Yuri Duarte', role: 'corretor', email: 'nelson@test.com' });

    const owner = await createLead(request, user.token, {
      name: 'Sérgio Augusto Lima', email: 'sergio.lima@example.com', phone: '11900001009',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    });
    const buyer = await createLead(request, user.token, {
      name: 'Gustavo Pacheco Leal', email: 'gustavo.leal@example.com', phone: '11900001017',
      source: 'WEBSITE', role: 'buyer', status: 'NEW',
      property_interest: { type: 'HOUSE', preferred_location: 'Atibaia', price_range: { min: 0, max: 2250000 }, features: { bedrooms: 4, parking: 4 } },
    });

    // Imóvel disponível para venda E permuta (exchange).
    const property = await createProperty(request, user.token, {
      title: 'Chácara Estrada do Horizonte 890, Bairro dos Pires, Atibaia/SP',
      description: 'Terreno ~2.400m², 4 dorm, piscina',
      status: 'published', publication_status: 'published',
      property_type: 'house', listing_type: 'sale', condition: 'used',
      address: { street: 'Estrada do Horizonte', number: '890', neighborhood: 'Bairro dos Pires', city: 'Atibaia', state: 'SP', state_code: 'SP', postal_code: '12945000', country: 'Brasil', country_code: 'BR' },
      pricing: { sale_price: { original_amount: 2250000, current_amount: 2200000, currency: 'BRL' } },
      areas: { land_area_m2: 2400 },
      features: { bedrooms: 4, bathrooms: 4, parking_spaces: 4 },
      owner: { id: owner.id, type: 'person', percentage: 100 },
      broker: { id: acc }, capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['sale', 'exchange'],
    });

    const deal = await createDeal(request, user.token, {
      type: 'SALE', property_id: property.id, owner_id: owner.id, customer_id: buyer.id,
      broker_id: acc, value: 2200000, customer_name: 'Gustavo Pacheco Leal', customer_role: 'comprador',
      owner_name: 'Sérgio Augusto Lima', owner_document: '94477909411',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    await addProposal(request, user.token, deal.id, { value: 2200000, payment_method: 'permuta_parcial', down_payment: 450000 });

    // Contrato de venda (minuta, sem assinatura) para materializar o plano.
    const start = new Date();
    const contract = await createContract(request, user.token, {
      deal_id: deal.id, type: 'venda', content: 'Contrato de venda com permuta parcial',
      value: 2200000, start_date: start.toISOString(),
      signatories: [
        { id: owner.id, name: 'Sérgio Augusto Lima', email: 'sergio.lima@example.com', role: 'vendedor' },
        { id: buyer.id, name: 'Gustavo Pacheco Leal', email: 'gustavo.leal@example.com', role: 'comprador' },
      ],
    });

    // SINAL (entrada 450k) + PERMUTA (troca 650k) + SALDO (financiamento 1.100k).
    const saldoDue = new Date(start); saldoDue.setUTCMonth(saldoDue.getUTCMonth() + 12);
    const res = await apiRequest(request, 'POST', `/sale-billing-plans/contracts/${contract.id}`, user.token, {
      deal_id: deal.id,
      buyer_party_id: buyer.id,
      owner_id: owner.id,
      property_id: property.id,
      mode: 'SINGLE',
      total_amount: 2200000,
      down_payment_amount: 450000,
      installment_amount: 0,
      installment_count: 1,
      first_due_date: start.toISOString(),
      troca_amount: 650000,
      troca_description: 'Apartamento entregue em permuta parcial',
      saldo_amount: 1100000,
      saldo_due_date: saldoDue.toISOString(),
      saldo_description: 'Financiamento imobiliário',
    });
    await expectOk(res, 'create sale billing plan');
    const body = (await res.json()) as { data: { down_payment_cents: number; troca_amount_cents: number; saldo_amount_cents: number }; charges_created: number };
    expect(body.charges_created).toBeGreaterThan(0);
    // Sinal e permuta materializados no plano (em centavos).
    expect(body.data.down_payment_cents).toBe(45000000);
    expect(body.data.troca_amount_cents).toBe(65000000);
    expect(body.data.saldo_amount_cents).toBe(110000000);
  });

  test('negócio com permuta parcial aparece na esteira', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/esteira');
    await expect(page.getByText('Gustavo Pacheco Leal', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c04-esteira-permuta.png', fullPage: true });
  });
});
