// help-screenshots.spec.ts — captura os prints da Central de Ajuda
// (toka/src/help/docs/img) renderizando as telas reais do app com fixtures
// fictícias (sem dados reais, sem rede externa). Executar:
//   E2E_SEED=suitee-ci-v1 npx playwright test --config=playwright.ci.config.ts help-screenshots.spec.ts
// Os PNGs são gravados direto na pasta img/ da fonte única da ajuda.
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IMG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/help/docs/img');

const ADMIN_USER = {
  id: 'fake-user-id',
  email: 'gino@example.com',
  firstname: 'Gino',
  lastname: 'Laranjeiras',
  role: 'user',
  functional_role: 'admin',
  account_type: 'individual',
  permission: 'owner',
  current_company_id: 'mci-company-id',
};

const now = '2026-10-03T10:00:00Z';

const lead = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `lead-${n}`,
  display_id: `LID-${String(n).padStart(4, '0')}`,
  name: ['Carla Menezes', 'Fábio Ramos', 'Gabriela Prado', 'Diego Santos', 'Eliane Costa', 'Bruno Teles'][n - 1] ?? `Lead ${n}`,
  email: `cliente${n}@example.com`,
  phone: `(11) 9${String(9000 + n)}-${String(1000 + n)}`,
  source: 'Site',
  status: 'Novo',
  role: 'buyer',
  interest_type: 'buy',
  preferred_location: 'Vila Mariana',
  interest_min_price: 400000,
  interest_max_price: 900000,
  is_client: false,
  broker_id: 'broker-1',
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const property = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `prop-${n}`,
  title: ['Apartamento Vila Mariana', 'Casa com piscina — Moema', 'Cobertura Jardins', 'Sobrado Centro', 'Kitnet Pinheiros', 'Terreno Granja Viana'][n - 1] ?? `Imóvel ${n}`,
  address: `Rua Exemplo, ${100 + n}`,
  neighborhood: 'Vila Mariana',
  city: 'São Paulo',
  state: 'SP',
  listing_type: n % 2 === 0 ? 'rent' : 'sale',
  price: 500000 + n * 120000,
  bedrooms: 2 + (n % 3),
  bathrooms: 1 + (n % 2),
  parking_spots: 1,
  total_area_m2: 60 + n * 12,
  status: ['available', 'captation', 'announced'][n % 3],
  image_url: '',
  images: [],
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const deal = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `deal-${n}`,
  display_id: `NEG-${String(n).padStart(4, '0')}`,
  type: n % 2 === 0 ? 'RENT' : 'SALE',
  status: ['NEGOTIATION', 'PROPOSAL', 'ANALYSIS', 'CONTRACT'][n % 4],
  property_id: `prop-${n}`,
  value: 600000 + n * 100000,
  commission: 36000 + n * 6000,
  broker_id: 'broker-1',
  parties: [],
  proposals: [],
  checklist: [],
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const charge = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `charge-${n}`,
  description: `Aluguel — ${['Carla Menezes', 'Fábio Ramos', 'Gabriela Prado', 'Diego Santos'][n - 1] ?? `Locação ${n}`}`,
  amount: 2800 + n * 350,
  due_date: '2026-10-05',
  status: ['pending', 'paid', 'overdue', 'pending'][n % 4],
  contract_id: `ctr-${n}`,
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const appointment = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `appt-${n}`,
  title: ['Visita — Apartamento Vila Mariana', 'Reunião com proprietário', 'Vistoria de saída', 'Assinatura de contrato'][n - 1] ?? `Compromisso ${n}`,
  type: ['visit', 'meeting', 'inspection', 'signature'][n % 4],
  starts_at: `2026-10-03T${String(8 + n).padStart(2, '0')}:00:00Z`,
  ends_at: `2026-10-03T${String(9 + n).padStart(2, '0')}:00:00Z`,
  lead_id: n % 2 === 0 ? `lead-${n}` : '',
  deal_id: '',
  property_id: '',
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const contract = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `ctr-${n}`,
  display_id: `CTR-${String(n).padStart(4, '0')}`,
  title: `Contrato de ${n % 2 === 0 ? 'locação' : 'compra e venda'} — ${['Carla Menezes', 'Fábio Ramos'][n % 2]}`,
  status: ['draft', 'awaiting_signature', 'signed', 'active'][n % 4],
  deal_id: `deal-${n}`,
  parties: [],
  installments: [],
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const rental = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `rental-${n}`,
  contract_id: `ctr-${n}`,
  property_id: `prop-${n}`,
  property_title: `Apartamento Vila Mariana ${n}`,
  tenant_name: ['Carla Menezes', 'Fábio Ramos'][n % 2],
  monthly_amount: 2800 + n * 300,
  status: 'active',
  start_date: '2026-01-10',
  end_date: '2027-01-09',
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const ticket = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `ticket-${n}`,
  subject: ['Boleto não chegou por e-mail', 'Agendar vistoria de saída', 'Segunda via do recibo', 'Dúvida sobre reajuste'][n - 1] ?? `Chamado ${n}`,
  status: ['open', 'in_progress', 'awaiting_info', 'resolved'][n % 4],
  priority: 'normal',
  channel: 'portal',
  requester_name: ['Gabriela Prado', 'Carla Menezes'][n % 2],
  created_at: now,
  updated_at: now,
  tenant_id: 'mci-company-id',
  ...overrides,
});

const member = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `member-${n}`,
  account_id: `member-${n}`,
  firstname: ['Bruno', 'Carla', 'Diego', 'Eliane'][n - 1] ?? `Membro ${n}`,
  lastname: ['Teles', 'Menezes', 'Santos', 'Costa'][n - 1] ?? '',
  email: `membro${n}@mci.com.br`,
  profile: ['owner', 'gestor', 'corretor', 'financeiro'][n - 1] ?? 'corretor',
  functional_role: ['admin', 'gestor', 'corretor', 'financeiro'][n - 1] ?? 'corretor',
  status: 'active',
  ...overrides,
});

// Um único handler roteado por caminho: fixture exato -> factory por padrão -> [].
function seedAdmin(page: Page, overrides: Record<string, unknown> = {}) {
  void overrides;
  const debugReq = process.env.PRINT_DEBUG_TEXT === '1';
  // Dica de sessão exigida pelo AuthContext desde o endurecimento de
  // 2026-09-21 (sem ela o boot nem tenta POST /auth/refresh).
  void page.addInitScript(() => window.localStorage.setItem('auth_has_session', '1'));
  return page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '') || '/';
    if (debugReq) console.log(`[req] ${route.request().method()} ${path}`);
    const respond = (data: unknown, extra: Record<string, unknown> = {}) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          statusCode: 200,
          data,
          total: Array.isArray(data) ? data.length : undefined,
          page: 1,
          limit: 1000,
          meta: { total: Array.isArray(data) ? data.length : 1 },
          ...extra,
        }),
      });

    let data: unknown = [];
    if (path === '/auth/refresh') return respond({ access_token: 'fake-token' });
    if (path === '/auth/me') return respond(ADMIN_USER);
    if (path === '/auth/companies') return respond([{ id: 'mci-company-id', type: 'company', company: { id: 'mci-company-id', name: 'MCI Imóveis', legal_name: 'MCI Imóveis LTDA', tax_id: '11222333000181', email: 'contato@mci.com.br', phone: '11999998888', type: 'imobiliaria', is_active: true, owner_id: ADMIN_USER.id, members: [{ account_id: ADMIN_USER.id, profile: 'owner' }] } }]);
    if (/^\/auth\/switch-/.test(path)) return respond({ access_token: 'fake-tenant-scoped' });
    if (path === '/me/permissions') return respond({ functional_role: 'admin', profile: 'owner', permissions: [] });
    if (path === '/settings/preferences') return respond({ last_company_id: null, consent: { terms_version: '1.0' } });
    if (path === '/company-settings/appearance') return respond({ primary_color: '#7C3AED', logo_url: '', theme: 'light' });

    if (path === '/leads/stats') return respond({ total: 128, conversion_rate: 32 });
    if (path === '/deals/stats') return respond({ monthly_sales: 2450000, active: 14 });
    if (/^\/leads\/roulette/.test(path)) return respond({ enabled: true, active_brokers: [1, 2, 3], config: { distribution: 'round_robin', sla_tiers: [{ name: 'Padrão', minutes: 30 }] } });
    if (/^\/leads\/sla/.test(path)) return respond({ tiers: [], pools: [] });
    if (/^\/leads\/pools/.test(path)) return respond([]);
    if (/^\/leads\b/.test(path)) return respond([lead(1, { status: 'Novo' }), lead(2, { status: 'Contatado' }), lead(3, { status: 'Qualificado' }), lead(4, { status: 'Visita agendada' }), lead(5, { status: 'Proposta' }), lead(6, { status: 'Negociação' })]);

    if (/^\/properties\/prop-1$/.test(path)) return respond(property(1, { images: [{ url: '/e2e-fixtures/fachada.jpg', description: 'Fachada' }], image_url: '/e2e-fixtures/fachada.jpg' }));
    if (/^\/properties\/[^/]+\/media/.test(path)) return respond([{ url: '/e2e-fixtures/fachada.jpg', description: 'Fachada' }]);
    if (/^\/properties\b/.test(path)) return respond([property(1), property(2, { status: 'captation' }), property(3, { status: 'announced' }), property(4), property(5, { listing_type: 'rent' }), property(6, { listing_type: 'rent' })]);

    if (/^\/deals\/deal-1$/.test(path)) return respond(deal(1, { status: 'PROPOSAL', parties: [{ id: 'party-1', name: 'Carla Menezes', role: 'buyer' }] }));
    if (/^\/deals\b/.test(path)) return respond([deal(1, { status: 'NEGOTIATION' }), deal(2, { status: 'PROPOSAL' }), deal(3, { status: 'ANALYSIS' }), deal(4, { status: 'CONTRACT' })]);

    if (/^\/contracts\/ctr-1$/.test(path)) return respond(contract(1, { parties: [{ id: 'party-1', name: 'Carla Menezes', role: 'buyer' }, { id: 'party-2', name: 'Bruno Teles', role: 'broker' }], installments: [{ number: 1, amount: 50000, due_date: '2026-11-10', status: 'pending' }] }));
    if (/^\/contracts\b/.test(path)) return respond([contract(1, { status: 'awaiting_signature' }), contract(2, { status: 'signed' }), contract(3, { status: 'active' }), contract(4, { status: 'draft' })]);

    if (/^\/rentals\/rental-1$/.test(path)) return respond(rental(1, { installments: [{ number: 1, amount: 3100, due_date: '2026-11-05', status: 'paid' }] }));
    if (/^\/rentals\/inspections/.test(path)) return respond([{ id: 'insp-1', type: 'exit', status: 'scheduled', property_title: 'Apartamento Vila Mariana 1', scheduled_at: '2026-10-20T09:00:00Z' }]);
    if (/^\/rentals\b/.test(path)) return respond([rental(1), rental(2), rental(3)]);

    if (/^\/appointments\b/.test(path)) return respond([appointment(1), appointment(2), appointment(3), appointment(4)]);

    if (/^\/messages\/channels/.test(path)) return respond([{ id: 'ch-1', type: 'lead', name: 'Lead — Carla Menezes', unread: 2 }]);
    if (/^\/messages\b/.test(path)) return respond([{ id: 'msg-1', channel_id: 'ch-1', sender: 'Carla Menezes', content: 'Olá, o apartamento ainda está disponível?', created_at: now, status: 'delivered' }]);

    if (/^\/charges\/stats/.test(path)) return respond({ pending: 42, overdue: 7, monthly: 318000 });
    if (/^\/charges\b/.test(path)) return respond([charge(1), charge(2, { status: 'paid' }), charge(3, { status: 'overdue' }), charge(4)]);

    if (/^\/transactions\b/.test(path)) return respond([]);
    if (/^\/transfers\b/.test(path)) return respond([]);
    if (/^\/commissions\b/.test(path)) return respond([]);
    if (/^\/invoices\b/.test(path)) return respond([]);

    if (/^\/tickets\b/.test(path)) return respond([ticket(1), ticket(2, { status: 'in_progress' }), ticket(3, { status: 'awaiting_info' }), ticket(4, { status: 'resolved' })]);

    if (/^\/fiscal\b/.test(path)) return respond([{ id: 'dimob-2026', kind: 'DIMOB', period: '2026', status: 'ready' }, { id: 'inf-2026', kind: 'informe', period: '2026', status: 'ready' }]);

    if (/^\/company\/members/.test(path) || /^\/companies\/members/.test(path) || /^\/company-members/.test(path)) return respond([member(1), member(2), member(3), member(4)]);
    if (/^\/companies\b/.test(path)) return respond([{ id: 'mci-company-id', name: 'MCI Imóveis', members: [member(1), member(2), member(3), member(4)] }]);

    return respond(data);
  });
}

async function shot(page: Page, name: string, url: string, options: { mobile?: boolean; fullPage?: boolean; waitForText?: string } = {}) {
  await page.goto(url);
  if (options.waitForText) {
    try {
      await expect(page.getByText(options.waitForText).first()).toBeVisible({ timeout: 12_000 });
    } catch {
      console.warn(`[prints] texto de espera não encontrado em ${url}: ${options.waitForText} — capturando mesmo assim`);
    }
  }
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(800);
  if (process.env.PRINT_DEBUG_TEXT) {
    const text = await page.locator('body').innerText().catch(() => '(sem corpo)');
    console.log(`=== DEBUG ${url} ===\n${String(text).slice(0, 500)}\n=== FIM ===`);
  }
  const file = path.join(IMG_DIR, name);
  await page.screenshot({ path: file, fullPage: options.fullPage ?? true });
  if (!fs.existsSync(file)) throw new Error(`screenshot não gravado: ${file}`);
}

test.describe('prints da Central de Ajuda', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('dashboard.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'dashboard.png', '/', { waitForText: 'Leads Ativos' });
  });
  test('imoveis.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'imoveis.png', '/imoveis', { waitForText: 'Apartamento Vila Mariana' });
  });
  test('imovel-detalhe.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'imovel-detalhe.png', '/imoveis/prop-1', { waitForText: 'Apartamento Vila Mariana' });
  });
  test('esteira.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'esteira.png', '/esteira', { waitForText: 'NEG-0001' });
  });
  test('contratos.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'contratos.png', '/contratos', { waitForText: 'CTR-0001' });
  });
  test('contrato-detalhe.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'contrato-detalhe.png', '/contratos/ctr-1', { waitForText: 'CTR-0001' });
  });
  test('locacao.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'locacao.png', '/locacao/rental-1', { waitForText: 'Carla Menezes' });
  });
  test('vistoria.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'vistoria.png', '/manutencao', { waitForText: 'Vistoria' });
  });
  test('agenda.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'agenda.png', '/agenda', { waitForText: 'Visita' });
  });
  test('mensagens.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'mensagens.png', '/mensagens', { waitForText: 'Carla Menezes' });
  });
  test('financeiro.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'financeiro.png', '/financeiro', { waitForText: 'Cobranças' });
  });
  test('cobrancas.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'cobrancas.png', '/financeiro/cobrancas', { waitForText: 'Aluguel' });
  });
  test('inadimplencia.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'inadimplencia.png', '/inadimplencia', { waitForText: 'Aluguel' });
  });
  test('fiscal.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'fiscal.png', '/fiscal', { waitForText: 'DIMOB' });
  });
  test('chamados.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'chamados.png', '/chamados', { waitForText: 'Boleto' });
  });
  test('equipe.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'equipe.png', '/empresas', { waitForText: 'MCI Imóveis' });
  });
  test('configuracoes.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'configuracoes.png', '/configuracoes', { waitForText: 'Perfil' });
  });
  test('roleta.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'roleta.png', '/roleta', { waitForText: 'Roleta' });
  });
  test('inteligencia.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'inteligencia.png', '/inteligencia', { waitForText: 'Suitee' });
  });
  test('ajuda.png', async ({ page }) => {
    await seedAdmin(page);
    await shot(page, 'ajuda.png', '/ajuda?t=financeiro', { waitForText: 'Central de Ajuda' });
  });

  test.describe('portal', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    test('portal-dashboard.png', async ({ page }) => {
      await seedPortal(page);
      await shot(page, 'portal-dashboard.png', '/portal', { waitForText: 'Sua compra' });
    });
    test('portal-imoveis.png', async ({ page }) => {
      await seedPortal(page);
      await shot(page, 'portal-imoveis.png', '/portal/imoveis', { waitForText: 'Casa Vitória Régia' });
    });
  });
});

const PORTAL_USER = {
  id: 'fake-user-id', email: 'cliente@example.test', firstname: 'Gabriela', lastname: 'Prado',
  role: 'user', functional_role: 'cliente', account_type: 'individual',
  permission: 'owner', current_company_id: 'company-1',
};

const PORTAL_DEAL = {
  id: 'deal-1', display_id: 'NEG-0001', type: 'SALE', status: 'NEGOTIATION',
  property_id: 'prop-casa', owner_id: 'lead-1', customer_id: 'lead-1',
  broker_id: 'broker-1', value: 1400000, commission: 70000, tenant_id: 'company-1',
  created_at: now, updated_at: now,
  my_party_id: 'party-1', parties: [], proposals: [], checklist: [],
};

const PORTAL_PROPERTY = {
  id: 'prop-casa', title: 'Casa Vitória Régia', address: 'Rua Vitória Régia, 152',
  neighborhood: 'Vila Gardênia', city: 'Atibaia', state: 'SP',
  listing_type: 'sale', price: 1400000, bedrooms: 3, bathrooms: 3, total_area_m2: 300,
  image_url: '/e2e-fixtures/fachada.jpg', images: [{ url: '/e2e-fixtures/fachada.jpg', description: 'Fachada' }],
};

async function seedPortal(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem('auth_has_session', '1'));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    let data: unknown = [];
    if (path === '/auth/refresh' || path === '/auth/portal/refresh' || /^\/auth\/switch-/.test(path)) data = { access_token: 'synthetic' };
    if (path === '/auth/me') data = PORTAL_USER;
    if (path === '/auth/companies') data = [];
    if (path === '/me/permissions') data = { functional_role: 'cliente', profile: 'cliente', permissions: [] };
    if (path === '/settings/preferences') data = { last_company_id: null, consent: { terms_version: '1.0' } };
    if (path === '/client-portal/deals') data = [PORTAL_DEAL];
    if (path === `/client-portal/deals/${PORTAL_DEAL.id}`) data = PORTAL_DEAL;
    if (path === `/client-portal/deals/${PORTAL_DEAL.id}/property`) data = PORTAL_PROPERTY;
    if (path === `/client-portal/deals/${PORTAL_DEAL.id}/recommendations`) data = [];
    if (path === '/client-portal/overview') data = [{ id: 'lead-1', recommended_property: { ...PORTAL_PROPERTY, match_score: 92, match_reasons: { price: 1, location: 1, used_weights: { price: 1, location: 1 } } }, matched_properties: [] }];
    if (path === '/client-portal/properties') data = [PORTAL_PROPERTY];
    if (path === '/client-portal/search') data = [PORTAL_PROPERTY];
    if (path === '/client-errors') { await route.fulfill({ status: 204 }); return; }
    const list = Array.isArray(data);
    await route.fulfill({
      json: { success: true, statusCode: 200, data, meta: { total: list ? (data as unknown[]).length : 1 } },
    });
  });
}
