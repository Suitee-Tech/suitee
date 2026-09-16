import { test, expect, type APIRequestContext } from '@playwright/test';
import {
  createTestUser,
  createProperty,
  createLead,
  createDeal,
  addProposal,
  createBroker,
  createPartnership,
  apiRequest,
  data,
  type TestUser,
} from './support/seed';
import { generateValidCnpj } from '../e2e/fixtures/api';
import { loginViaUI, gotoApp } from './support/helpers';

const API_URL = process.env.E2E_API_URL || 'http://localhost:8080/api/v1';

// Cenário 3 — Venda de alto padrão com parceria entre imobiliárias.
// André (proprietário, condomínio Vale Verde) vende para Débora. Origem por
// imobiliária parceira; comissão 6% com split Cariri/Sara/parceira.
test.describe.serial('Cenário 3 — Alto padrão com parceria', () => {
  let user = {} as TestUser;
  let propertyId = '';
  let ownerId = '';
  let buyerId = '';
  let dealId = '';
  let partnerCompanyId = '';

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);
    const acc = user.accountId;

    await createBroker(request, user.token, {
      id: acc,
      name: 'Sara Manuela Nicole da Paz',
      role: 'corretor',
      email: 'sara@test.com',
    });

    // Imobiliária parceira (empresa-alvo da parceria)
    const partnerRes = await apiRequest(request, 'POST', '/companies', user.token, {
      name: 'Parceiro Alto Padrão LTDA',
      legal_name: 'Parceiro Alto Padrão LTDA',
      tax_id: generateValidCnpj(`${Date.now()}12`),
      email: 'partner@test.com',
      phone: '11999991234',
      type: 'company',
      address: {
        street: 'Rua B',
        number: '2',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        zip_code: '01001000',
      },
    });
    expect(partnerRes.ok()).toBeTruthy();
    const partner = await data<{ id: string }>(partnerRes);
    partnerCompanyId = partner.id;
    expect(partnerCompanyId).toBeTruthy();

    // Parceria (split 60/40; imobiliária parceira apresenta o comprador)
    await createPartnership(request, user.token, {
      target_id: partnerCompanyId,
      type: 'partner',
      financial_config: {
        royalty_percentage: 0,
        commission_model: { owner_company_pct: 60, closing_company_pct: 40 },
        royalty_base: 'gross_commission',
      },
      sharing_config: { share_owner_contact: true, allow_co_brokering: true },
      permissions: [{ scope: 'shared_portfolio', access_level: 'view' }],
    });

    const owner = await createLead(request, user.token, {
      name: 'André Luiz Ferreira',
      email: 'andre.ferreira@example.com',
      phone: '11900001005',
      source: 'MANUAL',
      role: 'owner',
      status: 'CONTACTED',
      qualification: { cpf: '999.301.126-69', document: '99930112669' },
    });
    ownerId = owner.id;

    const buyer = await createLead(request, user.token, {
      name: 'Débora Cristina Paiva',
      email: 'debora.paiva@example.com',
      phone: '11900001012',
      source: 'REFERRAL',
      role: 'buyer',
      status: 'NEW',
      property_interest: {
        type: 'HOUSE',
        preferred_location: 'Atibaia',
        price_range: { min: 0, max: 3950000 },
        features: { bedrooms: 4, parking: 4 },
      },
    });
    buyerId = buyer.id;

    const property = await createProperty(request, user.token, {
      title: 'Residência Alameda Serra Negra 55, Condomínio Vale Verde, Atibaia/SP',
      description: '420m², 4 suítes, piscina, 4 vagas',
      status: 'published',
      publication_status: 'published',
      property_type: 'house',
      listing_type: 'sale',
      condition: 'new',
      address: {
        street: 'Alameda Serra Negra',
        number: '55',
        neighborhood: 'Condomínio Vale Verde',
        city: 'Atibaia',
        state: 'SP',
        state_code: 'SP',
        postal_code: '12945000',
        country: 'Brasil',
        country_code: 'BR',
      },
      pricing: { sale_price: { original_amount: 3950000, current_amount: 3480000, currency: 'BRL' } },
      areas: { built_area_m2: 420 },
      features: { bedrooms: 4, suites: 4, parking_spaces: 4, bathrooms: 6 },
      owner: { id: ownerId, type: 'person', percentage: 100 },
      broker: { id: acc },
      capturing_brokers: [{ id: acc, role: 'captador' }],
      available_for: ['sale'],
    });
    propertyId = property.id;

    const deal = await createDeal(request, user.token, {
      type: 'SALE',
      property_id: propertyId,
      owner_id: ownerId,
      customer_id: buyerId,
      broker_id: acc,
      value: 3480000,
      customer_name: 'Débora Cristina Paiva',
      customer_email: 'debora.paiva@example.com',
      customer_role: 'comprador',
      owner_name: 'André Luiz Ferreira',
      owner_email: 'andre.ferreira@example.com',
      owner_document: '99930112669',
      broker_participations: [{ broker_id: acc, role: 'fechamento', percentage: 100 }],
    });
    dealId = deal.id;

    await addProposal(request, user.token, dealId, {
      value: 3480000,
      payment_method: 'financiamento',
      down_payment: 1044000,
    });
  });

  test('parceria e negócio de alto padrão aparecem no sistema', async ({ page }) => {
    await loginViaUI(page, user.email);
    await gotoApp(page, '/parceiros');
    await expect(page.getByText('Parceiro Alto Padrão', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c03-parceiros.png', fullPage: true });

    await gotoApp(page, '/esteira');
    await expect(page.getByText('Débora Cristina Paiva', { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cariri/c03-esteira.png', fullPage: true });
  });
});
