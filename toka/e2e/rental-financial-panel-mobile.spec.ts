import { expect, test, type Page } from '@playwright/test';
import { waitForSettledUi } from './fixtures/waitForSettledUi';

const CAPTURE_DIR = process.env.E2E_CAPTURE_DIR;

const TEST_USER = {
  id: 'fake-user-id',
  email: 'gino@example.com',
  firstname: 'Bruno',
  lastname: 'Cariri',
  role: 'user',
  functional_role: 'admin',
  account_type: 'individual',
  permission: 'owner',
  current_company_id: 'mci-company-id',
};

const TEST_COMPANY = {
  id: 'mci-company-id',
  type: 'company',
  company: {
    id: 'mci-company-id',
    name: 'Cariri Imóveis',
    type: 'imobiliaria',
    is_active: true,
    owner_id: TEST_USER.id,
    members: [{ account_id: TEST_USER.id, profile: 'owner' }],
  },
};

const CONTRACT = {
  id: '8e38ef08-50db-4706-910c-bb3c8daa95eb',
  display_id: '8e38ef08',
  type: 'RENTAL',
  status: 'ACTIVE',
  tenant_id: TEST_COMPANY.id,
  property_id: 'prop-lodon',
  customer_id: 'lead-ariano',
  owner_id: 'owner-1',
  client: 'Ariano Suassuna',
  property_title: 'Lodon Residence',
  value: 3200,
  commission_pct: 10,
  late_fee_pct: 2,
  monthly_interest_pct: 1,
  start_date: '2026-12-01',
  end_date: '2027-12-01',
  due_day: 10,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
};

const RENTAL_CONFIG = {
  id: 'cfg-8e38ef08',
  contract_id: CONTRACT.id,
  tenant_id: TEST_COMPANY.id,
  property_id: CONTRACT.property_id,
  tenant_party_id: CONTRACT.customer_id,
  owner_id: CONTRACT.owner_id,
  start_date: '2026-12-01',
  end_date: '2027-12-01',
  first_charge_date: '2026-12-10',
  first_charge_type: 'same_month_pro_rata',
  default_due_day: 10,
  monthly_amount: 320_000,
  first_charge_paid: false,
  monthly_product_revision: 1,
  bundled_items: [
    { key: 'seguro_fianca', label: 'Seguro Fiança', amount: 8_000, enabled: true, apply_pro_rata: false },
    { key: 'condominio', label: 'Condomínio', amount: 30_000, enabled: true, apply_pro_rata: true },
    { key: 'iptu', label: 'IPTU', amount: 10_000, enabled: true, apply_pro_rata: true },
  ],
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
};

const UTILITY_ACCOUNTS = [
  {
    id: 'util-seguro',
    tenant_id: TEST_COMPANY.id,
    contract_id: CONTRACT.id,
    property_id: CONTRACT.property_id,
    type: 'SEGURO',
    provider: 'Seguradora',
    account_number: 'SF-100',
    responsible_party: 'TENANT',
    estimated_amount_cents: 8_000,
    auto_pay_enabled: true,
    status: 'ACTIVE',
    billing_mode: 'BUNDLED',
    bundled_item_key: 'seguro_fianca',
    apply_pro_rata: false,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 'util-condo',
    tenant_id: TEST_COMPANY.id,
    contract_id: CONTRACT.id,
    property_id: CONTRACT.property_id,
    type: 'CONDOMINIO',
    provider: 'Condo',
    account_number: 'CD-200',
    responsible_party: 'TENANT',
    estimated_amount_cents: 30_000,
    auto_pay_enabled: true,
    status: 'ACTIVE',
    billing_mode: 'BUNDLED',
    bundled_item_key: 'condominio',
    apply_pro_rata: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 'util-iptu',
    tenant_id: TEST_COMPANY.id,
    contract_id: CONTRACT.id,
    property_id: CONTRACT.property_id,
    type: 'IPTU',
    provider: 'Pref Muni',
    account_number: 'IP-300',
    responsible_party: 'TENANT',
    estimated_amount_cents: 10_000,
    auto_pay_enabled: true,
    status: 'ACTIVE',
    billing_mode: 'BUNDLED',
    bundled_item_key: 'iptu',
    apply_pro_rata: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
];

const REMINDER_RULES = [
  {
    id: 'rule-1',
    tenant_id: TEST_COMPANY.id,
    name: 'Lembrete D-3 antes do vencimento',
    trigger_type: 'BEFORE_DUE',
    offset_days: 3,
    channels: ['whatsapp', 'email'],
    template: 'Olá {{nome}}, lembrete de vencimento do aluguel referente ao imóvel {{imovel}} em 3 dias.',
    enabled: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
];

async function seedRentals(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem('auth_has_session', '1'));
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    let data: unknown = [];

    if (path === '/auth/refresh' || /^\/auth\/switch-/.test(path)) data = { access_token: 'fake' };
    else if (path === '/auth/me') data = TEST_USER;
    else if (path === '/auth/companies') data = [TEST_COMPANY];
    else if (path === '/me/permissions') {
      data = { functional_role: 'admin', profile: 'owner', permissions: ['contracts:read', 'contracts:write', 'charges:read', 'charges:write', 'finance:read', 'finance:write', 'finance:approve_transfer'] };
    } else if (path === '/settings/preferences') {
      data = { last_company_id: null, consent: { terms_version: '2.0' } };
    } else if (path === '/financial-settings') {
      data = { admin_fee_pct: 10, default_late_fee_pct: 2, default_monthly_interest_pct: 1, default_due_day: 10 };
    } else if (path === '/contracts' || path === '/contracts/') {
      data = [CONTRACT];
    } else if (path === `/contracts/${CONTRACT.id}`) {
      data = CONTRACT;
    } else if (path === `/rental-charge-configs/by-contract/${CONTRACT.id}`) {
      data = RENTAL_CONFIG;
    } else if (path === '/utility-accounts') {
      data = UTILITY_ACCOUNTS;
    } else if (path === '/reminder-rules') {
      data = REMINDER_RULES;
    } else if (path === '/client-errors') {
      await route.fulfill({ status: 204 });
      return;
    } else if (route.request().method() !== 'GET' && !/^\/auth\/(refresh|switch-)/.test(path)) {
      await route.fallback();
      return;
    }

    const list = Array.isArray(data);
    await route.fulfill({
      json: {
        success: true,
        statusCode: 200,
        data,
        meta: {
          total: list ? (data as unknown[]).length : 1,
          page: 1,
          limit: url.searchParams.get('limit') ?? 100,
          totalPages: 1,
        },
      },
    });
  });
}

async function inspectDialogLayout(page: Page) {
  return page.evaluate(() => {
    const panel = document.querySelector('[role="dialog"]') as HTMLElement | null;
    if (!panel) return null;
    const vw = window.innerWidth;

    const toBox = (r: DOMRect) => ({
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
      right: Math.round(r.right),
      bottom: Math.round(r.bottom),
    });

    const overlaps = (a: DOMRect, b: DOMRect) =>
      !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);

    const closeBtn = panel.querySelector('button[aria-label="Fechar painel"]');
    const closeRect = closeBtn?.getBoundingClientRect() ?? null;

    const overflowing = Array.from(panel.querySelectorAll('*'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ el, r }) => {
        const s = getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.right > vw + 1;
      })
      .slice(0, 10)
      .map(({ el, r }) => ({
        tag: `${el.tagName.toLowerCase()}.${String(el.className || '').split(/\s+/).slice(0, 3).join('.')}`,
        text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32),
        right: Math.round(r.right),
      }));

    // Verify no tab overlaps another tab and no tab overflows viewport.
    const tabs = Array.from(panel.querySelectorAll('[role="tab"]'));
    const tabOverlaps: Array<[number, number]> = [];
    for (let i = 0; i < tabs.length; i++) {
      for (let j = i + 1; j < tabs.length; j++) {
        if (overlaps(tabs[i].getBoundingClientRect(), tabs[j].getBoundingClientRect())) {
          tabOverlaps.push([i, j]);
        }
      }
    }

    // Check card action buttons do not overlap paragraph/description text.
    const textButtonOverlaps: Array<{ text: string; button: string }> = [];
    const cards = Array.from(panel.querySelectorAll('.rounded-xl.border'));
    for (const card of cards) {
      const paragraphs = Array.from(card.querySelectorAll('p'));
      const buttons = Array.from(card.querySelectorAll('button'));
      for (const p of paragraphs) {
        const pr = p.getBoundingClientRect();
        if (pr.width === 0 || pr.height === 0) continue;
        for (const btn of buttons) {
          const br = btn.getBoundingClientRect();
          if (br.width === 0 || br.height === 0) continue;
          if (overlaps(pr, br)) {
            textButtonOverlaps.push({
              text: (p.textContent || '').trim().slice(0, 30),
              button: (btn.getAttribute('aria-label') || btn.textContent || '').trim().slice(0, 30),
            });
          }
        }
      }
    }

    return {
      vw,
      closeReachable: !!closeRect && closeRect.right <= vw + 1 && closeRect.left >= -1,
      closeBox: closeRect ? toBox(closeRect) : null,
      overflowing,
      tabCount: tabs.length,
      tabOverlaps,
      textButtonOverlaps,
    };
  });
}

async function openRentalFinancialDrawer(page: Page) {
  await seedRentals(page);
  await page.goto(`/locacao?contract=${CONTRACT.id}&setup=1`);
  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Plano financeiro da locação' })).toBeVisible();
  await waitForSettledUi(page, dialog);
  await expect.poll(async () => {
    const b = await dialog.boundingBox();
    return b ? Math.round(b.x) : -1;
  }).toBe(0);
  return dialog;
}

for (const vp of [
  { name: 'celular 390', width: 390, height: 844, mobile: true },
  { name: 'celular 320', width: 320, height: 720, mobile: true },
]) {
  test.describe(`Plano financeiro da locação no ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile });

    test('tabs, contas inclusas e régua não transbordam nem sobrepõem texto no mobile', async ({ page }) => {
      const dialog = await openRentalFinancialDrawer(page);

      // 1. Aba Plano e composição
      const planoReport = await inspectDialogLayout(page);
      expect(planoReport).not.toBeNull();
      expect(planoReport!.closeReachable).toBe(true);
      expect(planoReport!.tabCount).toBe(3);
      expect(planoReport!.tabOverlaps).toEqual([]);
      expect(planoReport!.overflowing).toEqual([]);
      expect(planoReport!.textButtonOverlaps).toEqual([]);
      if (CAPTURE_DIR && vp.width === 390) {
        await page.screenshot({ path: `${CAPTURE_DIR}/mobile-390-plano.png`, fullPage: false });
        const saveBtn = dialog.getByRole('button', { name: /Salvar alterações do plano|Criar plano-base/i });
        await saveBtn.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${CAPTURE_DIR}/mobile-390-plano-bottom.png`, fullPage: false });
      }

      // 2. Aba Contas e pagamentos (cenário do print do usuário)
      await dialog.getByRole('tab', { name: /Contas e pagamentos/i }).click();
      await expect(dialog.getByText('Contas, responsabilidades e lançamentos')).toBeVisible();
      await expect(dialog.getByText('Seguradora — R$ 80,00 · Responsável: Inquilino')).toBeVisible();
      await waitForSettledUi(page, dialog);

      const contasReport = await inspectDialogLayout(page);
      expect(contasReport).not.toBeNull();
      expect(contasReport!.overflowing).toEqual([]);
      expect(contasReport!.tabOverlaps).toEqual([]);
      expect(contasReport!.textButtonOverlaps).toEqual([]);
      if (CAPTURE_DIR && vp.width === 390) {
        await page.screenshot({ path: `${CAPTURE_DIR}/mobile-390-contas.png`, fullPage: false });
      }

      // 3. Aba Régua de Comunicação
      await dialog.getByRole('tab', { name: /Régua de Comunicação/i }).click();
      await expect(dialog.getByText('Lembrete D-3 antes do vencimento')).toBeVisible();
      await waitForSettledUi(page, dialog);

      const reguaReport = await inspectDialogLayout(page);
      expect(reguaReport).not.toBeNull();
      expect(reguaReport!.overflowing).toEqual([]);
      expect(reguaReport!.tabOverlaps).toEqual([]);
      expect(reguaReport!.textButtonOverlaps).toEqual([]);

      const reguaAlignDiff = await page.evaluate(() => {
        const dialogEl = document.querySelector('[role="dialog"]')!;
        const toggle = dialogEl.querySelector('button[aria-label="Alternar regra de lembrete"]')!.getBoundingClientRect();
        const edit = dialogEl.querySelector('button[aria-label="Editar regra de lembrete"]')!.getBoundingClientRect();
        return Math.abs(toggle.y + toggle.height / 2 - (edit.y + edit.height / 2));
      });
      expect(reguaAlignDiff).toBeLessThanOrEqual(4);

      if (CAPTURE_DIR && vp.width === 390) {
        await page.screenshot({ path: `${CAPTURE_DIR}/mobile-390-regua.png`, fullPage: false });
      }
    });
  });
}
