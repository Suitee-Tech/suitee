import { expect, test, type Page } from '@playwright/test';

const CURRENT_YEAR = new Date().getFullYear();

const FAKE_JWT = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ sub: 'user-dimob-1', exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64url'),
  'sig',
].join('.');

const TEST_USER = {
  id: 'user-dimob-1',
  email: 'admin@cariri.com.br',
  firstname: 'Bruno',
  lastname: 'Cariri',
  role: 'user',
  functional_role: 'admin',
  account_type: 'individual',
  permission: 'owner',
  current_company_id: 'comp-dimob-1',
};

function buildCompanyState(overrides?: Record<string, unknown>) {
  return {
    id: 'comp-dimob-1',
    type: 'company',
    company: {
      id: 'comp-dimob-1',
      name: 'Cariri Imóveis',
      legal_name: 'Cariri Negócios Imobiliários Ltda',
      tax_id: '11222333000181',
      responsible_cpf: '52998224725',
      municipality_code: '7107',
      email: 'fiscal@cariri.com.br',
      phone: '11999990000',
      address: {
        street: 'Av. Paulista',
        number: '1000',
        complement: '',
        district: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
        zip_code: '01310100',
      },
      type: 'imobiliaria',
      is_active: true,
      owner_id: TEST_USER.id,
      members: [{ account_id: TEST_USER.id, profile: 'owner' }],
      ...overrides,
    },
  };
}

async function setupFiscalMocks(page: Page) {
  let companyRecord = buildCompanyState();
  let dimobReport: Record<string, unknown> = {
    id: '',
    tenant_id: 'comp-dimob-1',
    year: CURRENT_YEAR,
    status: 'PENDING',
    total_rentals: 2,
    total_sales: 1,
    total_amount: 903600,
    created_at: new Date().toISOString(),
  };
  let reportsHistory: Array<Record<string, unknown>> = [];
  let capturedGenerateBody: Record<string, unknown> | null = null;
  let capturedCompanyUpdate: Record<string, unknown> | null = null;
  let shouldFailDownloadBlob = false;

  await page.addInitScript(() => {
    window.localStorage.setItem('auth_has_session', '1');
    window.localStorage.setItem('current_company_id', 'comp-dimob-1');
    window.localStorage.setItem('suitee.system-notifications.asked.v1', '1');
  });

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = req.method();
    const origin = req.headers()['origin'] || 'http://localhost:5173';
    const corsHeaders = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Expose-Headers': 'Content-Disposition, X-Dimob-Warnings',
    };
    const fulfillJson = (status: number, body: unknown) =>
      route.fulfill({
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    if (method === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          ...corsHeaders,
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        },
      });
      return;
    }

    if (path === '/auth/refresh' || /^\/auth\/switch-/.test(path)) {
      await fulfillJson(200, { data: { access_token: FAKE_JWT } });
      return;
    }
    if (path === '/client-errors') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (path === '/auth/me') {
      await fulfillJson(200, { data: TEST_USER });
      return;
    }
    if (path === '/auth/companies') {
      await fulfillJson(200, { data: [companyRecord] });
      return;
    }
    if (path === '/companies/comp-dimob-1' && method === 'GET') {
      await fulfillJson(200, { data: companyRecord });
      return;
    }
    if (path === '/companies/comp-dimob-1' && method === 'PUT') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedCompanyUpdate = payload;
      companyRecord = buildCompanyState({
        responsible_cpf: payload.responsible_cpf ?? companyRecord.company.responsible_cpf,
        municipality_code: payload.municipality_code ?? companyRecord.company.municipality_code,
      });
      await fulfillJson(200, { data: companyRecord });
      return;
    }
    if (path === '/me/permissions') {
      await fulfillJson(200, {
        data: {
          functional_role: 'admin',
          profile: 'owner',
          permissions: ['fiscal:read', 'fiscal:generate', 'settings:read', 'settings:write', 'company:write'],
        },
      });
      return;
    }
    if (path === '/settings/preferences') {
      await fulfillJson(200, { data: { last_company_id: 'comp-dimob-1', consent: { terms_version: '2.0' } } });
      return;
    }
    if (path === '/company-settings') {
      await fulfillJson(200, {
        data: {
          creci: '12345-J',
          website: 'https://cariri.com.br',
          horarioAbertura: '08:00',
          horarioFechamento: '18:00',
          diasOperacao: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'],
        },
      });
      return;
    }
    if (path === '/company-settings/appearance') {
      await fulfillJson(200, { data: { primaryColor: '#0F766E', theme: 'light' } });
      return;
    }
    if (path === `/companies/comp-dimob-1/invitations` || path === `/companies/comp-dimob-1/members` || path === `/companies/comp-dimob-1/groups`) {
      await fulfillJson(200, { data: [] });
      return;
    }
    if (path === '/fiscal/calendar') {
      await fulfillJson(200, { data: [] });
      return;
    }
    if (path === '/fiscal/informes') {
      await fulfillJson(200, { data: [] });
      return;
    }
    if (path === `/fiscal/dimob/${CURRENT_YEAR}` && method === 'GET') {
      await fulfillJson(200, { data: dimobReport });
      return;
    }
    if (path === '/fiscal/dimob/generate' && method === 'POST') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedGenerateBody = payload;
      const isRetif = Boolean(payload.retificadora);
      dimobReport = {
        ...dimobReport,
        id: 'dimob-1',
        status: 'READY',
        declarante_cnpj: payload.company_cnpj || companyRecord.company.tax_id,
        declarante_nome: payload.company_name || companyRecord.company.legal_name,
        declarante_cpf_responsavel: payload.responsible_cpf || companyRecord.company.responsible_cpf,
        declarante_municipio_codigo: payload.municipality_code || companyRecord.company.municipality_code,
        retificadora: isRetif,
        receipt_number: isRetif ? payload.receipt_number : undefined,
        last_warnings: ['locação 1 com número de contrato "8E38EF08" (>6 posições) truncado para "8E38EF"'],
        generated_at: new Date().toISOString(),
      };
      reportsHistory = [
        {
          id: isRetif ? 'rep-dimob-2' : 'rep-dimob-1',
          type: 'DIMOB',
          name: isRetif ? `DIMOB Retificadora ${CURRENT_YEAR}` : `DIMOB ${CURRENT_YEAR}`,
          filename: `dimob-${CURRENT_YEAR}.txt`,
          file_url: `/api/v1/fiscal/dimob/${CURRENT_YEAR}/file`,
          generated_at: new Date().toISOString(),
          status: 'READY',
        },
        ...reportsHistory,
      ];
      await fulfillJson(201, { data: dimobReport });
      return;
    }
    if (path === `/fiscal/dimob/${CURRENT_YEAR}/submit` && method === 'POST') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      dimobReport = {
        ...dimobReport,
        status: 'SUBMITTED',
        receipt_number: payload.receipt_number,
        submitted_at: new Date().toISOString(),
      };
      await fulfillJson(200, { data: dimobReport });
      return;
    }
    if (path === `/fiscal/dimob/${CURRENT_YEAR}/file` && method === 'GET') {
      if (shouldFailDownloadBlob) {
        await fulfillJson(400, { message: 'imóvel Lodon Residence: CEP do imóvel pendentes' });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        headers: {
          ...corsHeaders,
          'Content-Disposition': `attachment; filename="dimob-${CURRENT_YEAR}.txt"`,
          'X-Dimob-Warnings': 'locacao 1 com numero de contrato "8E38EF08" truncado para "8E38EF"',
        },
        body: `DIMOB${' '.repeat(369)}\r\nR01${' '.repeat(267)}\r\nT9${' '.repeat(100)}\r\n`,
      });
      return;
    }
    if (path === '/fiscal/reports') {
      await fulfillJson(200, {
        success: true,
        statusCode: 200,
        data: reportsHistory,
        meta: { total: reportsHistory.length, page: 1, limit: 20, totalPages: 1 },
      });
      return;
    }
    if (path.startsWith('/fiscal/reports/') && path.endsWith('/download')) {
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        headers: {
          ...corsHeaders,
          'Content-Disposition': `attachment; filename="dimob-${CURRENT_YEAR}-snapshot.txt"`,
        },
        body: 'SNAPSHOT-IMUTAVEL-DIMOB\r\n',
      });
      return;
    }

    await fulfillJson(200, {
      success: true,
      statusCode: 200,
      data: [],
      meta: { total: 0, page: 1, limit: 100, totalPages: 1 },
    });
  });

  return {
    getGeneratedBody: () => capturedGenerateBody,
    getCompanyUpdate: () => capturedCompanyUpdate,
    setDownloadFailBlob: (v: boolean) => {
      shouldFailDownloadBlob = v;
    },
  };
}

test.describe('DIMOB end-to-end UX (Configurações + Relatórios Fiscais)', () => {
  test('atualiza CPF do responsável/TOM nas configurações, gera R02+R03/R04, trata erro Blob, transmite recibo e retifica', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const mocks = await setupFiscalMocks(page);

    // 1. Vai em Configurações → Empresa & Equipe e valida CPF do Responsável + Código Município TOM
    await page.goto('/configuracoes');
    await page.getByRole('button', { name: 'Empresa & Equipe' }).click();
    const cpfInput = page.getByLabel('CPF do Responsável (RFB / DIMOB)');
    await expect(cpfInput).toBeVisible();
    await expect(cpfInput).toHaveValue('529.982.247-25');
    const munInput = page.getByLabel('Código Município TOM (RFB)');
    await expect(munInput).toHaveValue('7107');

    // Altera e salva
    await munInput.fill('6001');
    const saveButton = page.getByRole('button', { name: /salvar alterações/i });
    const companyUpdateDone = page.waitForResponse(
      (res) => res.url().includes('/companies/comp-dimob-1') && res.request().method() === 'PUT',
    );
    await saveButton.click();
    await companyUpdateDone;
    await expect.poll(() => mocks.getCompanyUpdate()?.municipality_code).toBe('6001');

    // 2. Navega para /fiscal
    await page.goto('/fiscal');
    await expect(page.getByText('2 locações (R02)')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/1 venda \(R03\/R04\)/)).toBeVisible();
    await expect(page.getByText('Não gerada')).toBeVisible();

    // 3. Gera DIMOB e verifica payload completo da declarante + exibição dos avisos
    await page.getByRole('button', { name: 'Gerar DIMOB', exact: true }).click();
    await expect(page.getByText('Pronta para envio')).toBeVisible({ timeout: 15_000 });
    expect(mocks.getGeneratedBody()).toMatchObject({
      year: CURRENT_YEAR,
      company_cnpj: '11222333000181',
      responsible_cpf: '52998224725',
      municipality_code: '6001',
    });
    await expect(page.getByText(/Avisos \/ pendências de cadastro/i)).toBeVisible();

    // 4. Download com resposta 400 JSON em Blob exibe toast legível
    mocks.setDownloadFailBlob(true);
    await page.getByRole('button', { name: /baixar arquivo/i }).click();
    await expect(page.getByText(/CEP do imóvel pendentes/i)).toBeVisible();

    // 5. Download com sucesso lê X-Dimob-Warnings e entrega dimob-YYYY.txt
    mocks.setDownloadFailBlob(false);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /baixar arquivo/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`dimob-${CURRENT_YEAR}.txt`);
    await expect(page.getByText(/DIMOB gerada com advertências/i)).toBeVisible();

    // 6. Baixa snapshot imutável do histórico
    const [snapshotDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: `Baixar DIMOB ${CURRENT_YEAR}` }).click(),
    ]);
    expect(snapshotDownload.suggestedFilename()).toContain(`dimob-${CURRENT_YEAR}`);

    // 7. Registra transmissão com recibo -> status Transmitida
    await page.getByRole('button', { name: /registrar transmissão/i }).click();
    await page.getByLabel('Recibo oficial da Receita Federal').fill('0012345678');
    await page.getByRole('button', { name: /confirmar envio/i }).click();
    await expect(page.getByText('Transmitida', { exact: true })).toBeVisible();
    await expect(page.getByText('0012345678', { exact: true }).first()).toBeVisible();

    // 8. Inicia Retificadora a partir de declaração transmitida
    await page.getByRole('button', { name: /retificar dimob/i }).click();
    await expect(page.getByLabel('Número do recibo substituído')).toHaveValue('0012345678');
    await page.getByRole('button', { name: /retificar dimob/i }).click();
    await expect(page.getByText(`DIMOB Retificadora ${CURRENT_YEAR}`).first()).toBeVisible();
    expect(mocks.getGeneratedBody()).toMatchObject({
      retificadora: true,
      receipt_number: '0012345678',
    });
  });
});
