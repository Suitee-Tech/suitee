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

const FULL_CONTRACT_UUID = '8e38ef08-50db-4706-910c-bb3c8daa95eb';

const CONTRACT = {
  id: FULL_CONTRACT_UUID,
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

const CHARGES = [
  {
    id: 'chg-pending-1',
    tenant_id: TEST_COMPANY.id,
    contract_id: FULL_CONTRACT_UUID,
    tenant_party_id: 'lead-ariano',
    owner_id: 'owner-1',
    property_id: 'prop-lodon',
    type: 'RENT',
    description: 'Aluguel mensal 12/2026',
    reference_month: '2026-12',
    amount: 3680,
    late_fee: 0,
    interest: 0,
    discount: 0,
    total_amount: 3680,
    due_date: '2026-12-28',
    debtor_name: 'Ariano Suassuna',
    status: 'PENDING',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 'chg-paid-1',
    tenant_id: TEST_COMPANY.id,
    contract_id: FULL_CONTRACT_UUID,
    tenant_party_id: 'lead-ariano',
    owner_id: 'owner-1',
    property_id: 'prop-lodon',
    type: 'RENT',
    description: 'Aluguel proporcional 11/2026',
    reference_month: '2026-11',
    amount: 1200,
    late_fee: 0,
    interest: 0,
    discount: 0,
    total_amount: 1200,
    paid_amount: 1200,
    paid_at: '2026-11-10T14:00:00Z',
    payment_method: 'PIX',
    due_date: '2026-11-10',
    debtor_name: 'Ariano Suassuna',
    status: 'PAID',
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-10T14:00:00Z',
  },
];

const TRANSACTIONS = [
  {
    id: 'tx-manual-receivable-1',
    tenant_id: TEST_COMPANY.id,
    contract_id: '',
    type: 'receita',
    description: 'Taxa de expediente avulsa',
    value: 250,
    date: '2026-12-29',
    due_date: '2026-12-29',
    status: 'PENDING',
    payer_name: 'Carlos Mendes',
    payer_kind: 'tenant',
    category: 'Aluguel/Venda',
  },
];

const TRANSFERS = [
  {
    id: 'tr-1',
    tenant_id: TEST_COMPANY.id,
    contract_id: FULL_CONTRACT_UUID,
    owner_id: 'owner-1',
    owner_name: 'João da Cunha',
    charge_id: 'chg-paid-1',
    reference_month: '2026-11',
    gross_amount: 1200,
    admin_fee: 120,
    net_amount: 1080,
    status: 'PENDING',
    created_at: '2026-11-11T10:00:00Z',
    updated_at: '2026-11-11T10:00:00Z',
  },
  {
    id: 'tr-uuid-unlinked',
    tenant_id: TEST_COMPANY.id,
    contract_id: 'c9192837-50db-4706-910c-bb3c8daa9999',
    owner_id: 'owner-2',
    owner_name: 'Maria Clara',
    reference_month: '2026-11',
    gross_amount: 2000,
    admin_fee: 200,
    net_amount: 1800,
    status: 'PENDING',
    created_at: '2026-11-12T10:00:00Z',
    updated_at: '2026-11-12T10:00:00Z',
  },
  {
    id: 'tr-empty-contract',
    tenant_id: TEST_COMPANY.id,
    contract_id: '',
    owner_id: 'owner-3',
    owner_name: 'Pedro Alves',
    reference_month: '2026-11',
    gross_amount: 500,
    admin_fee: 50,
    net_amount: 450,
    status: 'PROCESSED',
    settled_without_balance: false,
    processed_at: '2026-11-15T10:00:00Z',
    created_at: '2026-11-15T10:00:00Z',
    updated_at: '2026-11-15T10:00:00Z',
  },
];

const KPIS = {
  tenant_id: TEST_COMPANY.id,
  generated_at: '2026-12-14T15:00:00Z',
  revenue_month_cents: 480000,
  revenue_last_30_cents: 480000,
  receivable_cents: 368000,
  overdue_cents: 120000,
  overdue_count: 1,
  delinquency_pct: 12.5,
  average_ticket_cents: 244000,
  active_contract_count: 4,
  commission_paid_month_cents: 60000,
  cash_balance_cents: 950000,
  owner_payable_cents: 180000,
  commission_payable_cents: 90000,
  partner_payable_cents: 0,
  royalty_payable_cents: 0,
  tax_withheld_cents: 25000,
  other_payable_cents: 15000,
  withdrawal_payable_cents: 50000,
  third_party_obligations_cents: 310000,
  other_commitments_cents: 50000,
  committed_funds_cents: 360000,
  agency_available_cash_cents: 590000,
  coverage_gap_cents: 0,
  unexpected_payable_debit_cents: 0,
};

const CASHFLOW = {
  tenant_id: TEST_COMPANY.id,
  from: '2026-10-01',
  to: '2026-12-31',
  granularity: 'month',
  generated_at: '2026-12-14T15:00:00Z',
  entries: [
    { period: '2026-10', inflow_cents: 420000, outflow_cents: 180000, net_cents: 240000 },
    { period: '2026-11', inflow_cents: 510000, outflow_cents: 210000, net_cents: 300000 },
    { period: '2026-12', inflow_cents: 480000, outflow_cents: 195000, net_cents: 285000 },
  ],
};

const DRE = {
  tenant_id: TEST_COMPANY.id,
  from: '2026-12-01',
  to: '2026-12-31',
  generated_at: '2026-12-14T15:00:00Z',
  revenue: [{ category: 'Taxa de administração', count: 4, total_cents: 480000 }],
  expense: [{ category: 'Despesas operacionais', count: 2, total_cents: 120000 }],
  net_cents: 360000,
};

const FINANCIAL_SUMMARY = {
  tenant_id: TEST_COMPANY.id,
  generated_at: '2026-12-14T15:00:00Z',
  receivables: {
    by_status: [{ status: 'PENDING', count: 1, total_cents: 368000 }],
    total_cents: 368000,
  },
  withdrawals: {
    by_status: [{ status: 'PENDING', count: 1, total_cents: 108000 }],
    total_cents: 108000,
  },
  delinquency: {
    overdue_count: 1,
    overdue_total_cents: 120000,
    average_days_overdue: 5,
  },
};

const RECONCILIATION_REPORT = {
  tenant_id: TEST_COMPANY.id,
  generated_at: '2026-12-14T15:00:00Z',
  dry_run: true,
  summary: {
    total_findings: 0,
    errors: 0,
    warnings: 0,
    duplicates: 0,
    orphans: 0,
    excess_alloc: 0,
    sub_alloc: 0,
    consistency: 0,
  },
  findings: [],
};

const DELINQUENCY_DASHBOARD = {
  stats: {
    total_overdue: 1,
    total_debt_amount: 1200,
    average_debt_amount: 1200,
    average_days_overdue: 5,
    recovery_rate: 72.5,
  },
  collection_stats: {
    active: 1,
    negotiated: 0,
    guarantee_activated: 0,
    judicial: 0,
    resolved: 2,
  },
  aging_report: [
    { label: '1 a 30', min_days: 1, max_days: 30, count: 1, total_debt: 1200 },
  ],
};

async function seedFinanceApi(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('auth_has_session', '1');
    window.localStorage.setItem('suitee.system-notifications.asked.v1', '1');
  });
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    let data: unknown = [];

    if (path === '/auth/refresh' || /^\/auth\/switch-/.test(path)) data = { access_token: 'fake' };
    else if (path === '/auth/me') data = TEST_USER;
    else if (path === '/auth/companies') data = [TEST_COMPANY];
    else if (path === '/me/permissions') {
      data = {
        functional_role: 'admin',
        profile: 'owner',
        permissions: [
          'contracts:read',
          'contracts:write',
          'charges:read',
          'charges:write',
          'finance:read',
          'finance:write',
          'finance:approve_transfer',
          'collections:read',
          'delinquency:run',
          'fiscal:read',
          'fiscal:generate',
        ],
      };
    } else if (path === '/settings/preferences') {
      data = { last_company_id: null, consent: { terms_version: '2.0' } };
    } else if (path === '/financial-settings') {
      data = { admin_fee_pct: 10, default_late_fee_pct: 2, default_monthly_interest_pct: 1, default_due_day: 10 };
    } else if (path === '/contracts' || path === '/contracts/') {
      data = [CONTRACT];
    } else if (path === '/charges') {
      data = CHARGES;
    } else if (path === '/transactions') {
      data = TRANSACTIONS;
    } else if (path === '/transfers') {
      data = TRANSFERS;
    } else if (path === '/reports/financial/kpis') {
      data = KPIS;
    } else if (path === '/reports/financial/cashflow') {
      data = CASHFLOW;
    } else if (path === '/reports/financial/dre') {
      data = DRE;
    } else if (path === '/reports/financial/summary') {
      data = FINANCIAL_SUMMARY;
    } else if (path === '/reports/financial/reconciliation') {
      data = RECONCILIATION_REPORT;
    } else if (path === '/delinquency/dashboard') {
      data = DELINQUENCY_DASHBOARD;
    } else if (path.startsWith('/fiscal/dimob/')) {
      data = {
        year: 2026,
        status: 'READY',
        has_cnpj: true,
        contracts_count: 1,
        generated_at: '2026-12-14T15:00:00Z',
      };
    } else if (path === '/fiscal/calendar') {
      data = [
        {
          id: 'dl-1',
          title: 'Entrega DIMOB',
          due_date: '2027-02-26',
          status: 'UPCOMING',
          description: 'Declaração anual de atividades imobiliárias.',
        },
      ];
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

test.describe('Módulo Financeiro no mobile 390x844', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('Recebimentos mantém FinanceAreaNav em linha única, KPIs sem quebra, ações visíveis e IA no topo', async ({ page }) => {
    await seedFinanceApi(page);
    await page.goto('/financeiro/cobrancas');

    await expect(page.getByRole('heading', { name: 'Recebimentos' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Aluguel mensal 12/2026').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Ariano Suassuna').first()).toBeVisible();
    await waitForSettledUi(page);

    // 1. Floating AI bubble must be docked in the navbar, not floating over tables/actions
    await expect(page.locator('[data-testid="suitee-ai-bubble"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="suitee-ai-navbar-trigger"]')).toBeVisible();

    // 2. FinanceAreaNav single row on mobile (height <= 60px)
    const nav = page.locator('nav[aria-label="Áreas do financeiro"]');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    expect(navBox!.height).toBeLessThanOrEqual(60);
    expect(navBox!.x + navBox!.width).toBeLessThanOrEqual(391);

    // 3. No document horizontal overflow and KPI monetary labels do not wrap across lines
    const layoutMetrics = await page.evaluate(() => {
      const vw = window.innerWidth;
      const docOverflow = document.documentElement.scrollWidth > vw + 1;
      const kpiValues = Array.from(document.querySelectorAll('.tabular-nums')).map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          text: (el.textContent || '').trim(),
          height: Math.round(rect.height),
          right: Math.round(rect.right),
        };
      });
      return { vw, docOverflow, kpiValues };
    });

    expect(layoutMetrics.docOverflow).toBe(false);
    expect(layoutMetrics.kpiValues.length).toBeGreaterThan(0);
    for (const kpi of layoutMetrics.kpiValues) {
      if (kpi.text.startsWith('R$')) {
        expect(kpi.height).toBeLessThanOrEqual(36);
        expect(kpi.right).toBeLessThanOrEqual(391);
      }
    }

    // 4. Mobile card action buttons (Baixar, Editar, Detalhes, Mais ações, Histórico) must be visible and unclipped inside viewport
    for (const label of ['Baixar', 'Editar', 'Detalhes', 'Mais ações', 'Histórico de alterações']) {
      const btn = page.getByRole('button', { name: label }).first();
      await expect(btn).toBeVisible();
      await btn.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    }

    if (CAPTURE_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${CAPTURE_DIR}/mobile-390-cobrancas.png`, fullPage: false });
    }
  });

  test('Conferência mascara UUID bruto e rotas financeiras secundárias não transbordam no mobile', async ({ page }) => {
    await seedFinanceApi(page);
    await page.goto('/financeiro/conciliacao');
    await expect(page.getByRole('heading', { name: 'Conferência financeira' }).first()).toBeVisible({ timeout: 20_000 });

    const nav = page.locator('nav[aria-label="Áreas do financeiro"]');

    for (const [slug, navLabel, expectedHeading] of [
      ['conciliacao', 'Conferência', 'Conferência financeira'],
      ['repasses', 'Repasses', 'Repasses'],
      ['contas', 'Contas & encargos', 'Contas & encargos'],
      ['inadimplencia', 'Inadimplência', 'Inadimplência'],
      ['fiscal', 'Fiscal', 'Relatórios Fiscais'],
      ['painel', 'Painel', 'Painel financeiro'],
    ] as const) {
      if (slug !== 'conciliacao') {
        const link = nav.getByRole('link', { name: navLabel });
        await link.scrollIntoViewIfNeeded();
        await link.click();
      }
      await expect(page.getByRole('heading', { name: expectedHeading }).first()).toBeVisible({ timeout: 15_000 });
      await expect(nav).toBeVisible();
      await expect(page.locator('[data-testid="suitee-ai-bubble"]')).toHaveCount(0);

      if (slug === 'conciliacao') {
        await expect(page.getByText('c9192837-50db-4706-910c-bb3c8daa9999')).toHaveCount(0);
        await expect(page.getByText('#c9192837').first()).toBeVisible();
        await expect(page.getByText('—').first()).toBeVisible();
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `overflow em ${navLabel}`).toBe(false);

      if (CAPTURE_DIR) {
        await page.screenshot({ path: `${CAPTURE_DIR}/mobile-390-${slug}.png`, fullPage: false });
      }
    }
  });
});

test.describe('Módulo Financeiro no desktop 1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false });

  test('todas as telas financeiras compartilham navegação única e IA acoplada no topo', async ({ page }) => {
    await seedFinanceApi(page);
    await page.goto('/financeiro/conciliacao');
    await expect(page.getByRole('heading', { name: 'Conferência financeira' }).first()).toBeVisible({ timeout: 20_000 });

    const nav = page.locator('nav[aria-label="Áreas do financeiro"]');

    for (const [slug, navLabel, expectedHeading] of [
      ['conciliacao', 'Conferência', 'Conferência financeira'],
      ['lancamentos', 'Lançamentos', 'Lançamentos'],
      ['cobrancas', 'Recebimentos', 'Recebimentos'],
      ['repasses', 'Repasses', 'Repasses'],
      ['contas', 'Contas & encargos', 'Contas & encargos'],
      ['inadimplencia', 'Inadimplência', 'Inadimplência'],
      ['fiscal', 'Fiscal', 'Relatórios Fiscais'],
      ['painel', 'Painel', 'Painel financeiro'],
    ] as const) {
      if (slug !== 'conciliacao') {
        await nav.getByRole('link', { name: navLabel }).click();
      }
      await expect(page.getByRole('heading', { name: expectedHeading }).first()).toBeVisible({ timeout: 15_000 });

      await expect(page.locator('[data-testid="suitee-ai-bubble"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="suitee-ai-navbar-trigger"]')).toBeVisible();
      await expect(nav).toBeVisible();

      if (slug === 'conciliacao') {
        const truncatedKpis = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('p.truncate')).filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
        });
        expect(truncatedKpis).toEqual([]);
      }

      if (slug === 'repasses') {
        const detailBtn = page.getByRole('button', { name: 'Detalhes' }).first();
        await expect(detailBtn).toBeVisible();
        const box = await detailBtn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
      }

      if (slug === 'fiscal') {
        const downloadBtn = page.getByRole('button', { name: /Baixar arquivo/i });
        await expect(downloadBtn).toBeVisible();
        const box = await downloadBtn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
      }

      if (CAPTURE_DIR) {
        await page.screenshot({ path: `${CAPTURE_DIR}/desktop-1280-${slug}.png`, fullPage: false });
      }
    }
  });
});
