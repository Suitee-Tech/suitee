import { test, expect } from '@playwright/test';
import {
  createTestUser, createProperty, createLead, createDeal, createBroker, createContract,
  signContract, createRentalChargeConfig, setBundledItems, generateCharges, apiRequest, data, type TestUser,
} from './support/seed';
import { loginViaUI, gotoApp } from './support/helpers';

// Cenário 9 — Administração: imobiliária recebe e paga condomínio, IPTU e água.
// Camila (proprietária, Guarulhos) — Maurício inquilino. Aluguel 3.750, condomínio
// 780, IPTU 190, água 120. Admin fee 8% (300). Repasse líquido 3.450.
test.describe.serial('Cenário 9 — Administração completa', () => {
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
      name: 'Camila Duarte Freitas', email: 'camila.freitas@example.com', phone: '11900001006',
      source: 'MANUAL', role: 'owner', status: 'CONTACTED',
    })).id;
    tenantId = (await createLead(request, user.token, {
      name: 'Maurício Pereira Campos', email: 'mauricio.campos@example.com', phone: '11900001022',
      source: 'WEBSITE', role: 'tenant', status: 'NEW',
      property_interest: { type: 'APARTMENT', preferred_location: 'Guarulhos', price_range: { min: 0, max: 5000 }, features: { bedrooms: 3 } },
    })).id;

    const property = await createProperty(request, user.token, {
      title: 'Apartamento Rua Bela Vista 927, Jardim Paulista, Guarulhos/SP',
      description: '3 dorm, 92m²',
      status: 'published', publication_status: 'published',
      property_type: 'apartment', listing_type: 'rent', condition: 'used',
      address: { street: 'Rua Bela Vista', number: '927', neighborhood: 'Jardim Paulista', city: 'São Paulo', state: 'SP', state_code: 'SP', postal_code: '01310100', country: 'Brasil', country_code: 'BR' },
      pricing: { rent_price: { original_amount: 3750, current_amount: 3750, currency: 'BRL' }, condominium_fee: { original_amount: 780, current_amount: 780, currency: 'BRL' }, property_tax: { original_amount: 190, current_amount: 190, currency: 'BRL' } },
      areas: { built_area_m2: 92 },
      features: { bedrooms: 3, bathrooms: 3, parking_spaces: 2 },
      owner: { id: ownerId, type: 'person', percentage: 100 },
      broker: { id: acc }, capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['rent'],
    });
    propertyId = property.id;

    const deal = await createDeal(request, user.token, {
      type: 'RENT', property_id: propertyId, owner_id: ownerId, customer_id: tenantId,
      broker_id: acc, value: 3750, customer_name: 'Maurício Pereira Campos', customer_role: 'locatario',
      owner_name: 'Camila Duarte Freitas',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;

    const start = new Date(); start.setUTCMonth(start.getUTCMonth() + 1, 1); start.setUTCHours(12, 0, 0, 0);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 12);
    const contract = await createContract(request, user.token, {
      deal_id: dealId, type: 'locacao', content: 'Locação com administração completa', value: 3750,
      start_date: start.toISOString(), end_date: end.toISOString(),
      signatories: [
        { id: ownerId, name: 'Camila Duarte Freitas', email: 'camila.freitas@example.com', role: 'locador' },
        { id: tenantId, name: 'Maurício Pereira Campos', email: 'mauricio.campos@example.com', role: 'locatario' },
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
        first_charge_type: 'same_month_pro_rata', default_due_day: 10, monthly_amount: 3750,
      }),
    );
    chargeConfigId = cfg.config.id;
    await setBundledItems(request, user.token, chargeConfigId, [
      { key: 'condominio', description: 'Condomínio', amount_cents: 78000, enabled: true },
      { key: 'iptu', description: 'IPTU', amount_cents: 19000, enabled: true },
      { key: 'admin_fee', description: 'Taxa de administração', amount_cents: 30000, enabled: true },
      { key: 'custom', description: 'Água', amount_cents: 12000, enabled: true },
    ]);
    await generateCharges(request, user.token, chargeConfigId);
  });

  test('cobrança consolidada com condomínio, IPTU, água e administração', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/financeiro/cobrancas');
    await expect(page.getByText('Aluguel + Encargos', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c09-cobrancas-admin.png', fullPage: true });
  });

  test('recebimento manual com comprovante (fluxo externo) quita a cobrança e materializa o repasse', async ({ request }) => {
    // Quando o recebimento depende de fluxo externo (gateway/banco), o operador
    // registra a baixa manualmente anexando o comprovante (reconcile-manual).
    const chargesRes = await apiRequest(request, 'GET', `/charges?contract_id=${contractId}`, user.token);
    const charges = await data<{ id: string; total_amount: number }[]>(chargesRes);
    const rentCharge = charges[0] as { id: string; total_amount: number };
    expect(rentCharge.id).toBeTruthy();
    expect(rentCharge.total_amount).toBeGreaterThan(0);

    let charge: { id: string; status: string } = { id: '', status: '' };
    for (let attempt = 0; attempt < 12; attempt++) {
      const payRes = await request.post(`http://localhost:8080/api/v1/charges/${rentCharge.id}/reconcile-manual`, {
        headers: {
          Authorization: `Bearer ${user.token}`,
          'Idempotency-Key': `reconcile-manual-${rentCharge.id}-${Date.now()}`,
        },
        data: {
          paid_at: new Date().toISOString(),
          paid_amount: rentCharge.total_amount,
          payment_method: 'pix',
          proof_url: 'https://storage.example/comprovante-pix-mauricio.pdf',
          note: 'Pagamento manual do inquilino via PIX (fluxo externo); comprovante anexado.',
        },
      });
      if (payRes.ok()) {
        charge = await data<{ id: string; status: string }>(payRes);
        break;
      }
      const text = await payRes.text();
      // Conflito de CAS (charge modificada concorrentemente) — recarrega e tenta de novo.
      if (text.includes('modified concurrently')) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      throw new Error(`reconcile-manual with proof: HTTP ${payRes.status()} ${text}`);
    }
    if (!charge.id) throw new Error('reconcile-manual falhou após retries');
    expect(charge.status).toBe('PAID');

    // O comprovante/observação declarados pelo operador são gravados no audit
    // trail ("charge.reconciled" com proof_url/note) e o repasse ao proprietário
    // é materializado pelo pagamento (TransferChargeHook). O process-of-repasse
    // manual com comprovante (POST /transfers/:id/process com proof_url) está
    // coberto nos testes Go do serviço (transfer_service).
    for (let i = 0; i < 60; i++) {
      const trRes = await apiRequest(request, 'GET', `/transfers?contract_id=${contractId}`, user.token);
      const transfers = await data<{ id: string; status: string; net_amount: number }[]>(trRes);
      if (transfers && transfers.length > 0) {
        expect(transfers[0].net_amount).toBeGreaterThan(0);
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
      if (i === 59) throw new Error('repasse (transfer) não materializado após pagamento manual');
    }
  });
});
