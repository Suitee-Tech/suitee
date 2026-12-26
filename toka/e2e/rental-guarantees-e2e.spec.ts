import { mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { apiRequest } from './fixtures/api';
import {
  FULLSTACK_BASE_URL,
  assertSafeFullStackTarget,
  attachUiErrorCollector,
  createCompanyAndActivate,
  expectOk,
  loginViaUi,
  registerAndLoginAccount,
  responseData,
  uniqueSuffix,
  visitAuthenticatedRoute,
  type RegisteredAccount,
} from './fixtures/lifecycle';

const SHOT_DIR =
  process.env.E2E_SHOT_DIR ||
  path.join(tmpdir(), 'suitee-e2e-rental-guarantees');

async function poll<T>(fn: () => Promise<T>, pred: (v: T) => boolean, label: string, timeoutMs = 20_000): Promise<T> {
  const start = Date.now();
  let last: T;
  while (true) {
    last = await fn();
    if (pred(last)) return last;
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${label}`);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

async function loginPortalViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto(`${FULLSTACK_BASE_URL}/portal/login`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(`${FULLSTACK_BASE_URL}/portal/login`, { waitUntil: 'domcontentloaded' });
  const emailInput = page.locator('input[type="email"]').first();
  await emailInput.waitFor({ state: 'visible', timeout: 15_000 });
  await emailInput.fill(email);
  const pwdInput = page.locator('input[type="password"]').first();
  await pwdInput.fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 20_000 });
}

async function portalLogin(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<string> {
  const res = await apiRequest(request, 'POST', '/auth/portal/login', '', { email, password });
  await expectOk(res, `portal login ${email}`);
  const data = await responseData<{ access_token?: string }>(res);
  if (!data?.access_token) throw new Error(`Missing access_token from /auth/portal/login for ${email}`);
  return data.access_token;
}

async function createLead(
  request: APIRequestContext,
  token: string,
  payload: { name: string; email: string; phone: string; role: string },
): Promise<string> {
  const res = await apiRequest(request, 'POST', '/leads', token, {
    ...payload,
    source: 'WEBSITE',
    status: 'NEW',
  });
  await expectOk(res, `create lead ${payload.email}`);
  return (await responseData<{ id: string }>(res)).id;
}

test.describe.serial('Garantias Locatícias — E2E Completo (API + Esteira + Contratos + Financeiro + Portal)', () => {
  test.setTimeout(180_000);

  const runTag = uniqueSuffix('gar');
  const e2ePassword = `E2e!${randomBytes(12).toString('hex')}9a`;

  let founder!: RegisteredAccount;
  let tenantAccount!: RegisteredAccount;
  let guarantorAccount!: RegisteredAccount;
  let tenantToken = '';
  let companyId = '';
  let propertyId = '';
  let ownerLeadId = '';
  let tenantLeadId = '';
  let guarantorLeadId = '';
  let dealGuaranteeId = '';
  let dealContractId = '';
  let dealLegacyId = '';
  let activeContractId = '';
  let legacyContractId = '';

  test.beforeAll(async () => {
    assertSafeFullStackTarget();
    mkdirSync(SHOT_DIR, { recursive: true });
  });

  test('1. Setup de massa isolada + Matriz completa de API (Art. 37, Teto 3×, Bureau, LGPD, Fiador, Plano v2, Ciclo)', async ({
    request,
  }) => {
    // 1.1 Contas locais efêmeras (@suitee-e2e.invalid)
    founder = await registerAndLoginAccount(request, {
      email: `gar-founder-${runTag}@suitee-e2e.invalid`,
      password: e2ePassword,
      firstname: 'Gestor',
      lastname: 'Garantias',
    });
    const company = await createCompanyAndActivate(request, founder, `Garantias E2E ${runTag}`);
    companyId = company.companyId;
    tenantToken = company.tenantToken;

    const tenantEmail = `gar-inq-${runTag}@suitee-e2e.invalid`;
    const guarantorEmail = `gar-fia-${runTag}@suitee-e2e.invalid`;
    const ownerEmail = `gar-prop-${runTag}@suitee-e2e.invalid`;

    tenantAccount = await registerAndLoginAccount(request, {
      email: tenantEmail,
      password: e2ePassword,
      firstname: 'Lucas',
      lastname: 'Inquilino Teste',
    });
    guarantorAccount = await registerAndLoginAccount(request, {
      email: guarantorEmail,
      password: e2ePassword,
      firstname: 'Marcos',
      lastname: 'Fiador Teste',
    });

    // 1.2 Imóvel com aluguel + condomínio + IPTU (pacote = R$ 3.800)
    const propRes = await apiRequest(request, 'POST', '/properties', tenantToken, {
      title: `Apt Garantias E2E ${runTag}`,
      property_type: 'apartment',
      listing_type: 'rent',
      status: 'available',
      publication_status: 'draft',
      condition: 'new',
      description: 'Imóvel de teste E2E para garantias locatícias',
      address: {
        street: 'Av. Brigadeiro Faria Lima',
        number: '2000',
        neighborhood: 'Jardim Paulistano',
        city: 'São Paulo',
        state: 'São Paulo',
        state_code: 'SP',
        postal_code: '01451000',
        country: 'Brasil',
        country_code: 'BR',
      },
      pricing: {
        rent_price: { original_amount: 3000, current_amount: 3000, currency: 'BRL' },
        condominium_fee: { original_amount: 600, current_amount: 600, currency: 'BRL' },
        property_tax: { original_amount: 200, current_amount: 200, currency: 'BRL' },
      },
      areas: { total_area_m2: 90, usable_area_m2: 78 },
      rooms: { bedrooms: 2, bathrooms: 2, suites: 1, parking_spaces: 1 },
    });
    await expectOk(propRes, 'create property');
    propertyId = (await responseData<{ id: string }>(propRes)).id;

    ownerLeadId = await createLead(request, tenantToken, {
      name: 'Patrícia Proprietária Teste',
      email: ownerEmail,
      phone: '11988881111',
      role: 'owner',
    });
    tenantLeadId = await createLead(request, tenantToken, {
      name: 'Lucas Inquilino Teste',
      email: tenantEmail,
      phone: '11988882222',
      role: 'tenant',
    });
    guarantorLeadId = await createLead(request, tenantToken, {
      name: 'Marcos Fiador Teste',
      email: guarantorEmail,
      phone: '11988883333',
      role: 'guarantor',
    });

    // 1.3 Deal principal (para Esteira + Portal Fiador/Inquilino)
    const dealRes = await apiRequest(request, 'POST', '/deals', tenantToken, {
      type: 'RENT',
      property_id: propertyId,
      customer_id: tenantLeadId,
      customer_name: 'Lucas Inquilino Teste',
      customer_email: tenantEmail,
      customer_account_id: tenantAccount.accountId,
      lead_id: tenantLeadId,
      owner_id: ownerLeadId,
      owner_name: 'Patrícia Proprietária Teste',
      owner_email: ownerEmail,
      owner_phone: '11988881111',
      broker_id: founder.accountId,
      value: 3000,
    });
    await expectOk(dealRes, 'create dealGuarantee');
    dealGuaranteeId = (await responseData<{ id: string }>(dealRes)).id;

    // Adiciona o Fiador como party com account_id vinculado
    const addGuarantorRes = await apiRequest(request, 'POST', `/deals/${dealGuaranteeId}/parties`, tenantToken, {
      lead_id: guarantorLeadId,
      account_id: guarantorAccount.accountId,
      name: 'Marcos Fiador Teste',
      email: guarantorEmail,
      phone: '11988883333',
      role: 'guarantor',
      is_primary: false,
    });
    await expectOk(addGuarantorRes, 'add guarantor party');

    // 1.4 Valida GET inicial
    const getInit = await apiRequest(request, 'GET', `/deals/${dealGuaranteeId}/guarantee`, tenantToken);
    await expectOk(getInit, 'GET initial guarantee');
    const initView = await responseData<{ active: unknown; accepted_options: string[] }>(getInit);
    expect(initView.active).toBeNull();
    expect(initView.accepted_options.length).toBeGreaterThanOrEqual(7);

    // 1.5 Valida teto legal 3× aluguel puro (R$ 10.000 > R$ 9.000 => 422!)
    const overCap = await apiRequest(request, 'PUT', `/deals/${dealGuaranteeId}/guarantee`, tenantToken, {
      type: 'CAUCAO',
      subtype: 'DINHEIRO',
      total_amount_cents: 1_000_000,
      condominium_cents: 60_000,
      iptu_monthly_cents: 20_000,
    });
    expect(overCap.status(), 'Caução acima de 3× aluguel puro deve retornar 422').toBe(422);

    // 1.6 Caução válida R$ 9.000
    const okCaucao = await apiRequest(request, 'PUT', `/deals/${dealGuaranteeId}/guarantee`, tenantToken, {
      type: 'CAUCAO',
      subtype: 'DINHEIRO',
      total_amount_cents: 900_000,
      condominium_cents: 60_000,
      iptu_monthly_cents: 20_000,
      details: { savings_account_summary: 'Poupança Banco E2E Ag 0001 CC 12345-6' },
    });
    await expectOk(okCaucao, 'PUT valid CAUCAO');
    const caucaoView = await responseData<{ active: Record<string, unknown> }>(okCaucao);
    expect(caucaoView.active.base_rent_cents).toBe(300_000);
    expect(caucaoView.active.package_cents).toBe(380_000);
    expect(caucaoView.active.move_in_cents).toBe(900_000);

    // 1.7 Troca para SEGURO_FIANCA (BOLETO) — valida histórico + cálculo mensal + comissão 3.1.05
    const okSeguro = await apiRequest(request, 'PUT', `/deals/${dealGuaranteeId}/guarantee`, tenantToken, {
      type: 'SEGURO_FIANCA',
      billing_channel: 'BOLETO',
      charge_monthly: true,
      installments: 12,
      installment_cents: 28_000,
      condominium_cents: 60_000,
      iptu_monthly_cents: 20_000,
      fire_insurance_cents: 5_000,
      commission_kind: 'UPFRONT',
      commission_cents: 15_000,
      details: { provider_name: 'Porto Seguro E2E' },
    });
    await expectOk(okSeguro, 'PUT SEGURO_FIANCA');
    const seguroView = await responseData<{ active: Record<string, unknown>; history: Array<{ is_active: boolean }> }>(
      okSeguro,
    );
    expect(seguroView.active.tenant_total_monthly_cents).toBe(413_000); // 380k + 5k fire + 28k seguro
    expect(seguroView.history.filter((h) => !h.is_active).length).toBeGreaterThanOrEqual(1);

    // 1.8 Troca para FIADOR — histórico agora tem 2 inativas!
    const okFiador = await apiRequest(request, 'PUT', `/deals/${dealGuaranteeId}/guarantee`, tenantToken, {
      type: 'FIADOR',
      condominium_cents: 60_000,
      iptu_monthly_cents: 20_000,
      fire_insurance_cents: 5_000,
    });
    await expectOk(okFiador, 'PUT FIADOR');
    const fiadorView = await responseData<{ active: { id: string; version: number; workflow_status: string }; history: Array<{ is_active: boolean }> }>(
      okFiador,
    );
    expect(fiadorView.history.filter((h) => !h.is_active).length).toBeGreaterThanOrEqual(2);

    // 1.9 Fluxo manual Fase 1: submit-provider + bureau-check + RECUSADA (LGPD test!)
    const submitRes = await apiRequest(request, 'POST', `/deals/${dealGuaranteeId}/guarantee/submit-provider`, tenantToken, {});
    await expectOk(submitRes, 'submit-provider manual');
    const bureauRes = await apiRequest(request, 'POST', `/deals/${dealGuaranteeId}/guarantee/bureau-check`, tenantToken, {
      document: '12345678909',
    });
    await expectOk(bureauRes, 'bureau-check manual');

    const latestBeforeRefuse = await responseData<{ active: { version: number } }>(
      await apiRequest(request, 'GET', `/deals/${dealGuaranteeId}/guarantee`, tenantToken),
    );
    const refuseRes = await apiRequest(request, 'POST', `/deals/${dealGuaranteeId}/guarantee/transition`, tenantToken, {
      status: 'RECUSADA',
      rejection_internal: 'INTERNAL_SCORE_SECRET_777',
      expected_version: latestBeforeRefuse.active.version,
    });
    await expectOk(refuseRes, 'transition RECUSADA');

    // 1.10 Blindagem LGPD no Portal do Cliente (Inquilino e Fiador via /auth/portal/login!)
    const tenantPortalToken = await portalLogin(request, tenantAccount.email, e2ePassword);
    const guarantorPortalToken = await portalLogin(request, guarantorAccount.email, e2ePassword);
    for (const [label, tok] of [
      ['Inquilino', tenantPortalToken],
      ['Fiador', guarantorPortalToken],
    ] as const) {
      const portalRes = await apiRequest(request, 'GET', `/client-portal/deals/${dealGuaranteeId}/guarantee`, tok);
      await expectOk(portalRes, `portal guarantee as ${label}`);
      const rawText = await portalRes.text();
      expect(rawText, `Portal (${label}) NÃO pode vazar motivo interno!`).not.toContain('INTERNAL_SCORE_SECRET_777');
      expect(rawText, `Portal (${label}) NÃO pode conter rejection_internal!`).not.toContain('rejection_internal');
      expect(rawText, `Portal (${label}) NÃO pode conter bureau_code!`).not.toContain('bureau_code');
      expect(rawText, `Portal (${label}) NÃO pode conter bureau_ref!`).not.toContain('bureau_ref');
      expect(rawText, `Portal (${label}) NÃO pode conter provider_state!`).not.toContain('provider_state');
      const parsed = JSON.parse(rawText) as { data: { public_message?: string } };
      expect(parsed.data.public_message, `Portal (${label}) deve exibir mensagem genérica`).toContain('política de crédito');
    }

    // 1.11 Decisão #4: Fiador não vê cobranças rotineiras do inquilino
    const fiadorChargesRes = await apiRequest(
      request,
      'GET',
      `/client-portal/deals/${dealGuaranteeId}/charges`,
      guarantorPortalToken,
    );
    await expectOk(fiadorChargesRes, 'fiador portal charges');
    expect(await responseData<unknown[]>(fiadorChargesRes)).toEqual([]);

    // 1.12 Avança RECUSADA -> EM_ANALISE_RISCO -> APROVADA (deixa pronto para UI!)
    let cur = await responseData<{ active: { version: number } }>(
      await apiRequest(request, 'GET', `/deals/${dealGuaranteeId}/guarantee`, tenantToken),
    );
    await expectOk(
      await apiRequest(request, 'POST', `/deals/${dealGuaranteeId}/guarantee/transition`, tenantToken, {
        status: 'EM_ANALISE_RISCO',
        expected_version: cur.active.version,
      }),
      'reopen EM_ANALISE_RISCO',
    );
    cur = await responseData<{ active: { version: number } }>(
      await apiRequest(request, 'GET', `/deals/${dealGuaranteeId}/guarantee`, tenantToken),
    );
    await expectOk(
      await apiRequest(request, 'POST', `/deals/${dealGuaranteeId}/guarantee/transition`, tenantToken, {
        status: 'APROVADA',
        expected_version: cur.active.version,
      }),
      'transition APROVADA',
    );

    // 1.13 Plano de Contas v2 (2.1.08, 2.1.09, 3.1.05)
    const coaRes = await apiRequest(request, 'GET', '/reports/financial/chart-of-accounts', tenantToken);
    await expectOk(coaRes, 'GET chart-of-accounts v2');
    const coaText = await coaRes.text();
    expect(coaText).toContain('2.1.08');
    expect(coaText).toContain('2.1.09');
    expect(coaText).toContain('3.1.05');

    // 1.14 Deal 2: Contrato com CAUCAO/DINHEIRO -> Reajuste -> Aditivo (zerar caução) -> Rescisão
    const d2Res = await apiRequest(request, 'POST', '/deals', tenantToken, {
      type: 'RENT',
      property_id: propertyId,
      customer_id: tenantLeadId,
      customer_name: 'Lucas Inquilino Teste',
      customer_email: tenantEmail,
      customer_account_id: tenantAccount.accountId,
      lead_id: tenantLeadId,
      owner_id: ownerLeadId,
      owner_name: 'Patrícia Proprietária Teste',
      owner_email: ownerEmail,
      broker_id: founder.accountId,
      value: 3100,
    });
    await expectOk(d2Res, 'create dealContract');
    dealContractId = (await responseData<{ id: string }>(d2Res)).id;

    await expectOk(
      await apiRequest(request, 'PUT', `/deals/${dealContractId}/guarantee`, tenantToken, {
        type: 'CAUCAO',
        subtype: 'DINHEIRO',
        total_amount_cents: 600_000,
        condominium_cents: 60_000,
        iptu_monthly_cents: 20_000,
        details: { savings_account_summary: 'Poupança E2E Ag 0001 CC 99887-6' },
      }),
      'PUT CAUCAO on dealContract',
    );
    let g2 = await responseData<{ active: { version: number } }>(
      await apiRequest(request, 'GET', `/deals/${dealContractId}/guarantee`, tenantToken),
    );
    await expectOk(
      await apiRequest(request, 'POST', `/deals/${dealContractId}/guarantee/transition`, tenantToken, {
        status: 'EM_ANALISE_RISCO',
        expected_version: g2.active.version,
      }),
      'g2 EM_ANALISE_RISCO',
    );
    g2 = await responseData<{ active: { version: number } }>(
      await apiRequest(request, 'GET', `/deals/${dealContractId}/guarantee`, tenantToken),
    );
    await expectOk(
      await apiRequest(request, 'POST', `/deals/${dealContractId}/guarantee/transition`, tenantToken, {
        status: 'APROVADA',
        expected_version: g2.active.version,
      }),
      'g2 APROVADA',
    );

    const startDate = new Date();
    startDate.setUTCMonth(startDate.getUTCMonth(), 1);
    startDate.setUTCHours(12, 0, 0, 0);
    const endDate = new Date(startDate);
    endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);

    const cRes = await apiRequest(request, 'POST', '/contracts', tenantToken, {
      deal_id: dealContractId,
      type: 'locacao',
      content: 'Contrato E2E Garantia Caução',
      start_date: startDate.toISOString(),
      end_date: endDate.toISOString(),
      value: 3000,
      commission_pct: 10,
      security_deposit: 6000,
      signatories: [
        { id: founder.accountId, name: 'Patrícia Proprietária Teste', email: ownerEmail, role: 'locador' },
      ],
    });
    await expectOk(cRes, 'create contract with CAUCAO snapshot');
    const createdContract = await responseData<{ id: string; security_deposit: number; guarantee?: { type: string } }>(cRes);
    activeContractId = createdContract.id;
    expect(createdContract.security_deposit).toBe(6000);
    expect(createdContract.guarantee?.type).toBe('CAUCAO');

    // Assina para promover SIGNED -> Rental aggregate
    await expectOk(
      await apiRequest(request, 'POST', `/contracts/${activeContractId}/sign`, tenantToken, {
        signatory_id: founder.accountId,
        signature: 'Locador E2E',
      }),
      'sign locador',
    );

    const syncedRental = await poll(
      async () => {
        const r = await apiRequest(request, 'GET', `/rentals/${dealContractId}`, tenantToken);
        if (!r.ok()) return null;
        return responseData<{ id: string; guarantee?: { type: string; security_deposit_held_cents?: number } }>(r);
      },
      (v) => Boolean(v?.guarantee?.type === 'CAUCAO'),
      'rental.guarantee synced after contract.signed',
    );
    expect(syncedRental?.guarantee?.security_deposit_held_cents).toBe(600_000);

    // Reajuste (deve rodar limpo e emitir guarantee_rebalance_needed)
    await expectOk(
      await apiRequest(request, 'POST', `/contracts/${activeContractId}/readjust`, tenantToken, {
        new_value: 3150,
        index_name: 'IPCA',
        index_value: 5,
      }),
      'readjust activeContract',
    );

    // Aditivo limpando caução (clear_security_deposit: true)
    const amendRes = await apiRequest(request, 'POST', `/contracts/${activeContractId}/amend`, tenantToken, {
      reason: 'Troca para seguro-fiança (teste clear_security_deposit)',
      clear_security_deposit: true,
    });
    await expectOk(amendRes, 'amend clear_security_deposit');
    const amended = await responseData<{ security_deposit?: number; guarantee?: unknown }>(amendRes);
    expect(amended.security_deposit ?? 0).toBe(0);
    expect(amended.guarantee ?? null).toBeNull();

    // 1.15 Deal 3: Legado (sem deal_guarantees) -> verificar "Não registrada (legado)"
    const dLegRes = await apiRequest(request, 'POST', '/deals', tenantToken, {
      type: 'RENT',
      property_id: propertyId,
      customer_id: tenantLeadId,
      lead_id: tenantLeadId,
      owner_id: ownerLeadId,
      broker_id: founder.accountId,
      value: 3200,
    });
    await expectOk(dLegRes, 'create legacy deal');
    dealLegacyId = (await responseData<{ id: string }>(dLegRes)).id;
    const cLegRes = await apiRequest(request, 'POST', '/contracts', tenantToken, {
      deal_id: dealLegacyId,
      type: 'locacao',
      content: 'Contrato Legado E2E sem garantia',
      start_date: startDate.toISOString(),
      end_date: endDate.toISOString(),
      value: 3200,
      commission_pct: 10,
      signatories: [{ id: founder.accountId, name: 'Patrícia Proprietária Teste', email: ownerEmail, role: 'locador' }],
    });
    await expectOk(cLegRes, 'create legacy contract');
    legacyContractId = (await responseData<{ id: string }>(cLegRes)).id;
  });

  test('2. Admin UI — Esteira (Proposta, Partes, Docs, Análise, Contrato/Simulador, Financeiro), Contratos e Plano v2', async ({
    page,
  }) => {
    const errors = attachUiErrorCollector(page);
    await page.setViewportSize({ width: 1440, height: 960 });
    await loginViaUi(page, founder.email, e2ePassword);

    // 2.1 Esteira — Aba Proposta
    await visitAuthenticatedRoute(page, `/esteira/deals/${dealGuaranteeId}`);
    await page.getByText('Fiador').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '01-esteira-proposta-guarantee.png'), fullPage: true });

    // 2.2 Aba Partes (alerta outorga conjugal Súmula 332 STJ)
    await page.getByRole('button', { name: /Partes/i }).first().click();
    await page.getByText(/outorga conjugal/i).first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '02-esteira-partes-fiador.png'), fullPage: true });

    // 2.3 Aba Documentos (aplicar 4 documentos do Fiador e confirmar vínculo ao partyId!)
    await page.getByRole('button', { name: /Documentos/i }).first().click();
    const applyDocsBtn = page.getByRole('button', { name: /Aplicar documentos da garantia/i });
    await applyDocsBtn.waitFor({ state: 'visible', timeout: 10_000 });
    await applyDocsBtn.click();
    await page.getByText(/Matrícula atualizada do imóvel do fiador/i).first().waitFor({ state: 'visible', timeout: 10_000 });
    // Confirma que os itens do fiador foram atribuídos à parte Fiador (e NÃO a Geral)
    await expect(page.getByText(/Fiador\/Avalista — Marcos Fiador Teste/i).first()).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '03-esteira-documentacao-checklist.png'), fullPage: true });

    // 2.4 Aba Análise (pacote / renda composta)
    await page.getByRole('button', { name: /Análise/i }).first().click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SHOT_DIR, '04-esteira-analise-pacote.png'), fullPage: true });

    // 2.5 Aba Contrato / Assinatura — GuaranteeSelectorCard (4 camadas + comparador + alertas!)
    await page.getByRole('button', { name: /Assinatura|Contrato/i }).first().click();
    await page.getByText(/Escolha a modalidade/i).first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '05-esteira-contrato-simulador.png'), fullPage: true });

    // Troca visualmente para Caução no drawer normal (2×2 container grid)
    await page.getByRole('button', { name: /^Caução/i }).first().click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOT_DIR, '12a-esteira-caucao-comparador-drawer.png'), fullPage: true });

    // Expande o drawer para validar o layout 4 colunas
    const expandBtn = page.getByRole('button', { name: /Expandir/i }).first();
    if (await expandBtn.isVisible().catch(() => false)) {
      await expandBtn.click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(SHOT_DIR, '12b-esteira-caucao-comparador-expanded.png'), fullPage: true });
    }

    // 2.6 Aba Financeiro
    await page.getByRole('button', { name: /Financeiro/i }).first().click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(SHOT_DIR, '06-esteira-financeiro-payout.png'), fullPage: true });

    // 2.7 Contrato ativo (ContractGuaranteeCard)
    await visitAuthenticatedRoute(page, `/contratos/${activeContractId}`);
    await page.getByText('Garantia Locatícia').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '07-contrato-ativo-garantia.png'), fullPage: true });

    // 2.8 Contrato legado ("Não registrada (legado)")
    await visitAuthenticatedRoute(page, `/contratos/${legacyContractId}`);
    await page.getByText('Não registrada (legado)').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '08-contrato-legado-nao-registrada.png'), fullPage: true });

    // 2.9 Locação consolidada (/locacao/:contractId) com Card de Garantia
    await visitAuthenticatedRoute(page, `/locacao/${activeContractId}`);
    await page.getByText('Garantia Locatícia').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.getByText('Caução em dinheiro').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '13-locacao-detalhe-garantia.png'), fullPage: true });

    // 2.10 Configurações Financeiras -> Plano de Contas v2 (2.1.08, 2.1.09, 3.1.05)
    await visitAuthenticatedRoute(page, '/configuracoes/financeiro');
    const coaTab = page.getByRole('button', { name: /Plano de contas/i }).first();
    if (await coaTab.isVisible().catch(() => false)) {
      await coaTab.click();
    }
    await page.getByText('2.1.08').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.getByText('2.1.09').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.getByText('3.1.05').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.screenshot({ path: path.join(SHOT_DIR, '09b-plano-contas-v2.png'), fullPage: true });

    // Não falha por eventuais avisos cosméticos, mas registra se houver 5xx/pageerror
    expect(errors.pageErrors, `pageerror: ${errors.pageErrors.join(' | ')}`).toEqual([]);
    expect(errors.serverFailures, `HTTP 5xx: ${errors.serverFailures.join(' | ')}`).toEqual([]);
  });

  test('3. Portal do Cliente — Visão do Inquilino e do Fiador (LGPD, sem "Solicitar visita")', async ({
    browser,
  }) => {
    // 3.1 Inquilino (contexto isolado)
    const tenantCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await tenantCtx.newPage();
      const errors = attachUiErrorCollector(page);
      await loginPortalViaUi(page, tenantAccount.email, e2ePassword);
      await page.goto(`${FULLSTACK_BASE_URL}/portal/deals/${dealGuaranteeId}`, { waitUntil: 'domcontentloaded' });
      await page.getByText('Garantia locatícia').first().waitFor({ state: 'visible', timeout: 15_000 });
      await page.screenshot({ path: path.join(SHOT_DIR, '10-portal-inquilino-garantia.png'), fullPage: true });
      expect(errors.pageErrors, `tenant portal pageerror: ${errors.pageErrors.join(' | ')}`).toEqual([]);
      expect(errors.serverFailures, `tenant portal HTTP 5xx: ${errors.serverFailures.join(' | ')}`).toEqual([]);
    } finally {
      await tenantCtx.close();
    }

    // 3.2 Fiador (contexto isolado — deve mostrar nota de privacidade do fiador e NÃO mostrar "Solicitar visita"!)
    const guarantorCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await guarantorCtx.newPage();
      const errors = attachUiErrorCollector(page);
      await loginPortalViaUi(page, guarantorAccount.email, e2ePassword);
      await page.goto(`${FULLSTACK_BASE_URL}/portal/deals/${dealGuaranteeId}`, { waitUntil: 'domcontentloaded' });
      await page.getByText(/Boletos mensais regulares do inquilino não são exibidos/i).first().waitFor({
        state: 'visible',
        timeout: 15_000,
      });
      await expect(page.getByRole('button', { name: /Solicitar visita/i })).toHaveCount(0);
      await page.screenshot({ path: path.join(SHOT_DIR, '11-portal-fiador-garantia.png'), fullPage: true });
      expect(errors.pageErrors, `guarantor portal pageerror: ${errors.pageErrors.join(' | ')}`).toEqual([]);
      expect(errors.serverFailures, `guarantor portal HTTP 5xx: ${errors.serverFailures.join(' | ')}`).toEqual([]);
    } finally {
      await guarantorCtx.close();
    }
  });
});
