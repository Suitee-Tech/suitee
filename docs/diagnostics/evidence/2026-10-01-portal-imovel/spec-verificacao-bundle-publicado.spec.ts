import { test, expect, type Page } from '@playwright/test';

// Verificação no ARTEFATO PUBLICADO (app-beta.suitee.com.br), com a API mockada
// no navegador: prova que o bundle de release 50ce4d50 traz a galeria, as
// características, as comodidades, a descrição e a regra de endereço.

const user = {
  id: 'u', email: 'qa@example.test', firstname: 'Q', lastname: 'A',
  role: 'user', functional_role: 'cliente', account_type: 'individual',
  permission: 'owner', current_company_id: 'company-1',
};

const DEAL = {
  id: 'deal-1', display_id: 'NEG-0001', type: 'SALE', status: 'PROPOSAL',
  property_id: 'prop-casa', owner_id: 'lead-1', customer_id: 'lead-1',
  broker_id: 'broker-1', value: 1400000, commission: 70000, tenant_id: 'company-1',
  created_at: '2026-09-30T10:00:00Z', updated_at: '2026-09-30T10:00:00Z',
  my_party_id: 'party-buyer', my_role: 'buyer', parties: [], proposals: [], checklist: [],
};

const PROPERTY = {
  id: 'prop-casa',
  title: 'Casa Vitória Régia',
  address: 'Rua Vitória Régia, 152',
  neighborhood: 'Vila Gardênia',
  city: 'Atibaia',
  state: 'SP',
  listing_type: 'sale',
  price: 1400000,
  bedrooms: 3,
  suites: 4,
  bathrooms: 3,
  parking_spaces: 8,
  total_area_m2: 300,
  usable_area_m2: 300,
  amenities: ['piscina'],
  description: 'Casa Vitória Régia',
  image_url: '/e2e-fixtures/fachada.jpg',
  images: [
    { url: '/e2e-fixtures/fachada.jpg', description: 'Fachada' },
    { url: '/e2e-fixtures/piscina.jpg', description: 'Piscina' },
    { url: '/e2e-fixtures/sala.jpg', description: 'Sala de estar' },
  ],
};

async function seed(page: Page, property: unknown) {
  await page.addInitScript(() => window.localStorage.setItem('auth_has_session', '1'));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    let data: unknown = [];
    if (path === '/auth/refresh' || path === '/auth/portal/refresh' || /^\/auth\/switch-/.test(path)) data = { access_token: 'synthetic' };
    if (path === '/auth/me') data = user;
    if (path === '/auth/companies') data = [];
    if (path === '/me/permissions') data = { functional_role: 'cliente', profile: 'cliente', permissions: [] };
    if (path === '/settings/preferences') data = { last_company_id: null, consent: { terms_version: '1.0' } };
    if (path === '/client-portal/deals') data = [DEAL];
    if (path === '/client-portal/deals/deal-1') data = DEAL;
    if (path === '/client-portal/deals/deal-1/property') data = property;
    if (path === '/client-portal/overview') data = [];
    if (path === '/client-errors') { await route.fulfill({ status: 204 }); return; }
    if (route.request().method() !== 'GET' && !/^\/auth\/(refresh|portal\/refresh|switch-)/.test(path)) { await route.fallback(); return; }
    await route.fulfill({ json: { success: true, statusCode: 200, data, meta: { total: Array.isArray(data) ? (data as unknown[]).length : 1 } } });
  });
}

test('bundle publicado: detalhe do imóvel do negócio traz o cadastro completo, sem preço', async ({ page }) => {
  await seed(page, PROPERTY);
  await page.goto('/portal/imoveis/prop-casa');

  await expect(page.getByText('1/3')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('suítes')).toBeVisible();
  await expect(page.getByText('vagas')).toBeVisible();
  await expect(page.getByText('Sobre o imóvel')).toBeVisible();
  await expect(page.getByText('Rua Vitória Régia, 152')).toBeVisible();
  await expect(page.getByText('Endereço completo liberado após agendar a visita.')).toHaveCount(0);

  // O cadastro TEM preço; a tela do portal não o anuncia.
  await expect(page.getByText(/R\$/)).toHaveCount(0);
  await expect(page.getByText('Preço sob consulta')).toHaveCount(0);

  await page.screenshot({ path: '/Users/macbookair/toca/docs/diagnostics/evidence/2026-10-01-portal-imovel/depois-bundle-publicado-390x844.png', fullPage: true });
});

test('bundle publicado: miniatura navega e a foto abre em tela cheia', async ({ page }) => {
  await seed(page, PROPERTY);
  await page.goto('/portal/imoveis/prop-casa');

  await expect(page.getByText('1/3')).toBeVisible({ timeout: 30_000 });

  // Miniatura fora da caixa da foto: clicável (antes o overflow-hidden a cortava).
  await page.getByRole('button', { name: 'Ver foto 3: Sala de estar' }).click();
  await expect(page.getByText('3/3')).toBeVisible();
  await expect(page.getByText('Sala de estar')).toBeVisible();

  // Tela cheia.
  await page.getByRole('button', { name: /Ampliar/ }).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Ir para foto 3' })).toBeVisible();
  await page.screenshot({ path: '/Users/macbookair/toca/docs/diagnostics/evidence/2026-10-01-portal-imovel/tela-cheia-bundle-publicado-390x844.png' });
  await viewer.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('bundle publicado: vitrine mascarada explica como liberar o endereço', async ({ page }) => {
  await seed(page, { ...PROPERTY, address: '' });
  await page.goto('/portal/imoveis/prop-casa');

  await expect(page.getByText('Vila Gardênia, Atibaia, SP')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Endereço completo liberado após agendar a visita.')).toBeVisible();
  await expect(page.getByText('Rua Vitória Régia, 152')).toHaveCount(0);
});
