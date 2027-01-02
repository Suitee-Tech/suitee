import { expect, test } from '@playwright/test';
import { apiRequest } from './fixtures/api';
import {
  assertSafeFullStackTarget,
  attachUiErrorCollector,
  CleanupRegistry,
  createCompanyAndActivate,
  createCompanyInvitation,
  ensureBrokerProfile,
  expectOk,
  FULLSTACK_API_URL,
  FULLSTACK_BASE_URL,
  listCompanyMembers,
  loginAccountSession,
  loginViaUi,
  poll,
  postWithIdempotency,
  registerAndLoginAccount,
  responseData,
  switchCompanyContext,
  uniqueSuffix,
  visitAuthenticatedRoute,
  type RegisteredAccount,
} from './fixtures/lifecycle';

interface RentalChargeConfig {
  id: string;
  contract_id: string;
}

interface ChargePayment {
  id: string;
  amount_cents: number;
}

interface FinancialCharge {
  id: string;
  contract_id: string;
  total_amount: number;
  paid_amount?: number;
  status: string;
  due_date?: string;
  reference_month?: string;
  payments?: ChargePayment[];
}

interface OwnerTransfer {
  id: string;
  contract_id: string;
  source_charge_id?: string;
  status: string;
  gross_rent: number;
  net_amount: number;
}

interface CommissionItem {
  id: string;
  deal_id: string;
  contract_id?: string;
  broker_id: string;
  role?: string;
  amount: number;
  status: string;
}

interface PayoutOrderItem {
  id: string;
  contract_id?: string;
  recipient_type: string;
  recipient_id?: string;
  amount_cents: number;
  funding_required_cents?: number;
  funded_amount_cents?: number;
  status: string;
}

interface SaleBillingPlan {
  id: string;
  contract_id: string;
  mode: string;
  total_amount_cents: number;
}

interface TransactionItem {
  id: string;
  contract_id: string;
  tenant_id: string;
}

interface CategoryBucket {
  category: string;
  total_cents: number;
}

interface ReconciliationReport {
  dry_run: boolean;
  findings: unknown[];
  summary: {
    total_findings: number;
    errors: number;
    warnings: number;
  };
}

const PASSWORD = 'Suitee@E2E123!';
const E2E_PROOF_URL = 'https://example.invalid/suitee-e2e-proof.pdf';

test.describe.serial('Full lifecycle E2E: Usuário -> Empresa -> Equipe -> Negócio/Contrato -> Financeiro', () => {
  test.beforeAll(() => {
    assertSafeFullStackTarget();
  });

  const runTag = uniqueSuffix('journey');
  const cleanup = new CleanupRegistry();

  let founder!: RegisteredAccount;
  let companyId = '';
  let founderTenantToken = '';
  let companyName = '';

  let brokerEmail = '';
  let brokerAccountId = '';
  let brokerTenantToken = '';

  let financeUser!: RegisteredAccount;
  let financeTenantToken = '';

  let ownerLeadId = '';
  let tenantLeadId = '';
  let buyerLeadId = '';

  let rentalPropertyId = '';
  let rentalDealId = '';
  let rentalContractId = '';
  let rentalConfigId = '';
  let rentChargeId = '';
  let rentChargeTotal = 0;
  let rentPartialPayment = 0;
  let rentTransferId = '';
  let brokerRentPayoutId = '';

  let salePropertyId = '';
  let saleDealId = '';
  let saleContractId = '';
  let saleDownPaymentChargeId = '';
  let saleDownPaymentTotal = 0;

  test.afterAll(async ({ request }) => {
    await cleanup.flush(request);
  });

  test('1. Criação de usuário fundador, validação de auth e login real na UI', async ({ page, request }) => {
    const email = `founder-${runTag}@suitee-e2e.invalid`;
    founder = await registerAndLoginAccount(request, {
      email,
      password: PASSWORD,
      firstname: 'Marina',
      lastname: 'Fundadora',
    });

    // Guardas negativas de autenticação
    const badLogin = await request.post(`${FULLSTACK_API_URL}/auth/login`, {
      data: { email, password: 'WrongPassword!123' },
    });
    expect(badLogin.ok()).toBeFalsy();

    const unauthMe = await request.get(`${FULLSTACK_API_URL}/auth/me`, {
      headers: { Authorization: 'Bearer invalid-jwt-token' },
    });
    expect(unauthMe.status()).toBe(401);

    // Login real via interface web (conta recém-criada sem empresa redireciona para /onboarding)
    const uiErrors = attachUiErrorCollector(page);
    await loginViaUi(page, email, PASSWORD);
    await expect(page).toHaveURL(/\/(onboarding|empresas)/);
    uiErrors.assertClean('Stage 1 login UI');
  });

  test('2. Criação da empresa, troca de contexto de tenant e exibição em /empresas', async ({ page, request }) => {
    companyName = `Suitee Imóveis ${runTag}`;
    const created = await createCompanyAndActivate(request, founder, companyName);
    companyId = created.companyId;
    founderTenantToken = created.tenantToken;

    const companyRes = await apiRequest(request, 'GET', `/companies/${companyId}`, founderTenantToken);
    await expectOk(companyRes, 'get created company');
    const fetched = await responseData<{ id: string; name?: string; tax_id?: string }>(companyRes);
    expect(fetched.id).toBe(companyId);

    const uiErrors = attachUiErrorCollector(page);
    await loginViaUi(page, founder.email, PASSWORD);
    await visitAuthenticatedRoute(page, '/empresas', new RegExp(companyName));
    uiErrors.assertClean('Stage 2 /empresas UI');
  });

  test('3. Adição de usuários (convite público via UI + adição direta + grupo + RBAC)', async ({ browser, page, request }) => {
    // 3A. Convite oficial de corretor -> leitura pública -> aceite completo na UI /invite?token=...
    brokerEmail = `corretor-${runTag}@suitee-e2e.invalid`;
    const invite = await createCompanyInvitation(request, founderTenantToken, companyId, {
      name: 'Carlos Corretor',
      email: brokerEmail,
      role: 'corretor',
    });
    expect(invite.status).toBe('pending');

    const publicInfoRes = await request.get(`${FULLSTACK_API_URL}/auth/invitations/${invite.token}`);
    await expectOk(publicInfoRes, 'get public invitation info');
    const publicInfo = await responseData<{ email: string; company_id: string; role: string; is_registered: boolean }>(
      publicInfoRes,
    );
    expect(publicInfo.email).toBe(brokerEmail);
    expect(publicInfo.company_id).toBe(companyId);
    expect(publicInfo.role).toBe('corretor');

    const brokerPage = await browser.newPage();
    const brokerUiErrors = attachUiErrorCollector(brokerPage);
    await brokerPage.goto(`${FULLSTACK_BASE_URL}/invite?token=${encodeURIComponent(invite.token)}`, {
      waitUntil: 'domcontentloaded',
    });
    await brokerPage.locator('input[name="firstName"]').waitFor({ state: 'visible' });
    await brokerPage.locator('input[name="firstName"]').fill('Carlos');
    await brokerPage.locator('input[name="lastName"]').fill('Corretor');
    await brokerPage.locator('input[name="password"]').fill(PASSWORD);
    await brokerPage.locator('input[name="confirmPassword"]').fill(PASSWORD);

    const mailpitBase = (process.env.E2E_MAILPIT_URL || 'http://localhost:54324').replace(/\/$/, '');
    const sentAtMs = Date.now() - 2_000;
    const sendCodePromise = brokerPage.waitForResponse(
      (res) => res.url().includes(`/auth/invitations/${invite.token}/send-code`) && res.request().method() === 'POST',
    );
    await brokerPage.getByRole('button', { name: /Enviar código/i }).click();
    const sendCodeRes = await sendCodePromise;
    expect(sendCodeRes.ok()).toBeTruthy();

    const inviteCode = await poll(
      async () => {
        const listRes = await request.get(`${mailpitBase}/api/v1/messages`, { timeout: 10_000 });
        if (!listRes.ok()) return '';
        const listBody = (await listRes.json()) as {
          messages?: Array<{ ID: string; Created?: string; To?: Array<{ Address?: string }>; Subject?: string }>;
        };
        const candidate = (listBody.messages ?? []).find((msg) => {
          const toMatch = (msg.To ?? []).some((t) => (t.Address || '').toLowerCase() === brokerEmail.toLowerCase());
          const createdMs = msg.Created ? Date.parse(msg.Created) : 0;
          return toMatch && createdMs >= sentAtMs;
        });
        if (!candidate) return '';
        const detailRes = await request.get(`${mailpitBase}/api/v1/message/${candidate.ID}`, { timeout: 10_000 });
        if (!detailRes.ok()) return '';
        const detail = (await detailRes.json()) as { Text?: string; HTML?: string };
        const strippedHtml = (detail.HTML ?? '')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ');
        const text = `${detail.Text ?? ''}\n${strippedHtml}`;
        const match = /(?<![#0-9])\b(\d{6})\b/.exec(text);
        return match?.[1] ?? '';
      },
      (code) => /^\d{6}$/.test(code),
      `Mailpit verification code for ${brokerEmail}`,
      30_000,
    );
    await brokerPage.locator('input[data-slot="input-otp"]').fill(inviteCode);

    const acceptResponsePromise = brokerPage.waitForResponse(
      (res) => res.url().includes(`/auth/invitations/${invite.token}/accept`) && res.request().method() === 'POST',
    );
    await brokerPage.getByRole('button', { name: /Criar conta e Acessar/i }).click();
    const acceptRes = await acceptResponsePromise;
    expect(acceptRes.ok()).toBeTruthy();
    await brokerPage.waitForURL((url) => !url.pathname.startsWith('/invite'), { timeout: 20_000 });
    brokerUiErrors.assertClean('Stage 3A /invite acceptance UI');
    await brokerPage.close();

    // Obtém tokens do corretor e confirma account_id no tenant
    const brokerSession = await loginAccountSession(request, { email: brokerEmail, password: PASSWORD });
    brokerAccountId = brokerSession.accountId;
    brokerTenantToken = await switchCompanyContext(request, brokerSession, companyId);

    // 3B. Cadastro + adição direta via POST /companies/:id/users + PATCH papel + Grupo
    financeUser = await registerAndLoginAccount(request, {
      email: `financeiro-${runTag}@suitee-e2e.invalid`,
      password: PASSWORD,
      firstname: 'Fernanda',
      lastname: 'Financeira',
    });

    const addDirectRes = await apiRequest(request, 'POST', `/companies/${companyId}/users`, founderTenantToken, {
      account_id: financeUser.accountId,
      firstname: financeUser.firstname,
      lastname: financeUser.lastname,
      email: financeUser.email,
      password: PASSWORD,
      role: 'gestor',
      profile: 'member',
    });
    await expectOk(addDirectRes, 'direct add user to company');
    const preRoleToken = await switchCompanyContext(request, financeUser, companyId);

    // Atualiza papel funcional do usuário adicionado para "financeiro" (revoga token pré-alteração)
    const updateRoleRes = await apiRequest(
      request,
      'PATCH',
      `/companies/${companyId}/members/${financeUser.accountId}`,
      founderTenantToken,
      { functional_role: 'financeiro' },
    );
    await expectOk(updateRoleRes, 'update member functional_role to financeiro');
    const revokedCheckRes = await apiRequest(request, 'GET', `/companies/${companyId}/members`, preRoleToken);
    expect(revokedCheckRes.status()).toBe(401);

    // Cria grupo de equipe e vincula membro financeiro
    const createGroupRes = await apiRequest(request, 'POST', `/companies/${companyId}/groups`, founderTenantToken, {
      name: 'Equipe Financeira E2E',
      description: 'Operação de cobranças e repasses',
      functional_role: 'financeiro',
    });
    await expectOk(createGroupRes, 'create team group');
    const groupId = (await responseData<{ id: string }>(createGroupRes)).id;
    const addToGroupRes = await apiRequest(
      request,
      'POST',
      `/companies/${companyId}/groups/${groupId}/members`,
      founderTenantToken,
      { account_id: financeUser.accountId },
    );
    await expectOk(addToGroupRes, 'add financeiro user to group');

    // Reautentica após revogação ("sign in again") e reemite token pós-corte Redis (unix+1s)
    financeTenantToken = (
      await poll(
        async () => {
          const freshSession = await loginAccountSession(request, {
            email: financeUser.email,
            password: PASSWORD,
          });
          const token = await switchCompanyContext(request, freshSession, companyId);
          const probe = await apiRequest(request, 'GET', `/companies/${companyId}/members`, token);
          return { token, ok: probe.status() === 200 };
        },
        (res) => res.ok,
        'financeiro token valid after role and group updates',
      )
    ).token;

    // Valida 3 membros ativos na API
    const members = await listCompanyMembers(request, founderTenantToken, companyId);
    expect(members.find((m) => m.account_id === founder.accountId)?.profile).toBe('owner');
    expect(members.find((m) => m.account_id === brokerAccountId)?.functional_role).toBe('corretor');
    expect(members.find((m) => m.account_id === financeUser.accountId)?.functional_role).toBe('financeiro');

    // 3C. RBAC: corretor pode ler membros, mas não gerenciar convites (403)
    const brokerMembersRes = await apiRequest(request, 'GET', `/companies/${companyId}/members`, brokerTenantToken);
    expect(brokerMembersRes.status()).toBe(200);
    const brokerInviteAttempt = await apiRequest(request, 'POST', `/companies/${companyId}/invite`, brokerTenantToken, {
      email: `unauthorized-${runTag}@suitee-e2e.invalid`,
      role: 'corretor',
    });
    expect(brokerInviteAttempt.status()).toBe(403);

    // UI Configurações -> Empresa & Equipe exibe membros adicionados
    const uiErrors = attachUiErrorCollector(page);
    await loginViaUi(page, founder.email, PASSWORD);
    await visitAuthenticatedRoute(page, '/configuracoes', /Configurações/);
    await page.getByRole('button', { name: 'Empresa & Equipe' }).click();
    await expect(page.locator('body')).toContainText('Equipe da Empresa', { timeout: 15_000 });
    await expect(page.locator('body')).toContainText('Carlos Corretor');
    await expect(page.locator('body')).toContainText('Fernanda Financeira');
    uiErrors.assertClean('Stage 3 Settings/Team UI');
  });

  test('4. Cadastro de imóvel, leads e negócio de locação com rateio entre os usuários', async ({ page, request }) => {
    for (const member of [
      { id: founder.accountId, name: `${founder.firstname} ${founder.lastname}`, role: 'admin', email: founder.email },
      { id: brokerAccountId, name: 'Carlos Corretor', role: 'corretor', email: brokerEmail },
    ]) {
      await ensureBrokerProfile(request, founderTenantToken, member);
    }

    const propRes = await apiRequest(request, 'POST', '/properties', founderTenantToken, {
      title: `Casa Locação E2E ${runTag}`,
      property_type: 'house',
      listing_type: 'rent',
      status: 'available',
      publication_status: 'draft',
      condition: 'new',
      address: {
        street: 'Rua Augusta',
        number: '500',
        neighborhood: 'Consolação',
        city: 'São Paulo',
        state: 'São Paulo',
        state_code: 'SP',
        postal_code: '01304000',
        country: 'Brasil',
        country_code: 'BR',
      },
      pricing: {
        rent_price: { original_amount: 3000, current_amount: 3000, currency: 'BRL' },
      },
    });
    await expectOk(propRes, 'create rental property');
    rentalPropertyId = (await responseData<{ id: string }>(propRes)).id;
    cleanup.track(`/properties/${rentalPropertyId}`, founderTenantToken);

    const ownerRes = await apiRequest(request, 'POST', '/leads', founderTenantToken, {
      name: 'Patrícia Proprietária Teste',
      email: `owner-${runTag}@suitee-e2e.invalid`,
      phone: '11988881111',
      source: 'REFERRAL',
      status: 'NEW',
      role: 'owner',
    });
    await expectOk(ownerRes, 'create owner lead');
    ownerLeadId = (await responseData<{ id: string }>(ownerRes)).id;
    cleanup.track(`/leads/${ownerLeadId}`, founderTenantToken);

    const tenantRes = await apiRequest(request, 'POST', '/leads', founderTenantToken, {
      name: 'Lucas Inquilino Teste',
      email: `tenant-${runTag}@suitee-e2e.invalid`,
      phone: '11988882222',
      source: 'WEBSITE',
      status: 'NEW',
      role: 'tenant',
    });
    await expectOk(tenantRes, 'create tenant lead');
    tenantLeadId = (await responseData<{ id: string }>(tenantRes)).id;
    cleanup.track(`/leads/${tenantLeadId}`, founderTenantToken);

    // Rateio entre o corretor convidado (70%) e o fundador (30%)
    const dealRes = await apiRequest(request, 'POST', '/deals', founderTenantToken, {
      type: 'RENT',
      property_id: rentalPropertyId,
      customer_id: tenantLeadId,
      lead_id: tenantLeadId,
      owner_id: ownerLeadId,
      broker_id: brokerAccountId,
      value: 3000,
      broker_participations: [
        { broker_id: brokerAccountId, role: 'fechamento', percentage: 70 },
        { broker_id: founder.accountId, role: 'captador', percentage: 30 },
      ],
    });
    await expectOk(dealRes, 'create rental deal with broker split');
    rentalDealId = (await responseData<{ id: string }>(dealRes)).id;
    cleanup.track(`/deals/${rentalDealId}`, founderTenantToken);

    const proposalRes = await apiRequest(request, 'POST', `/deals/${rentalDealId}/proposals`, founderTenantToken, {
      value: 3000,
      conditions: 'Locação 12 meses E2E',
      payment_method: 'pix',
    });
    await expectOk(proposalRes, 'add proposal to rental deal');
    expect((await responseData<{ status: string }>(proposalRes)).status).toBe('PROPOSAL');

    // Política de avanço exige aceite da proposta pelas partes antes de entrar em ANALYSIS
    const blockedStatusRes = await apiRequest(request, 'PATCH', `/deals/${rentalDealId}/status`, founderTenantToken, {
      status: 'ANALYSIS',
    });
    expect(blockedStatusRes.status()).toBe(400);

    // Define comissão oficial do negócio (20%) e trava rateio 70/30 via PUT /broker-participations
    const splitRes = await apiRequest(
      request,
      'PUT',
      `/deals/${rentalDealId}/broker-participations`,
      founderTenantToken,
      {
        commission: 20,
        participations: [
          { broker_id: brokerAccountId, role: 'fechamento', percentage: 70 },
          { broker_id: founder.accountId, role: 'captador', percentage: 30 },
        ],
      },
    );
    await expectOk(splitRes, 'set rental deal commission and broker participations');

    // Corretor convidado visualiza imóveis, leads e esteira no navegador
    const brokerUiErrors = attachUiErrorCollector(page);
    await loginViaUi(page, brokerEmail, PASSWORD);
    await visitAuthenticatedRoute(page, '/imoveis', new RegExp(`Casa Locação E2E ${runTag}`));
    await visitAuthenticatedRoute(page, '/leads');
    await visitAuthenticatedRoute(page, `/esteira/deals/${rentalDealId}`);
    brokerUiErrors.assertClean('Stage 4 Broker operational UI');
  });

  test('5. Contrato de locação assinado materializa config, comissões e bloqueia repasse/payout pré-caixa', async ({ request }) => {
    const startDate = new Date();
    startDate.setUTCMonth(startDate.getUTCMonth() + 1, 1);
    startDate.setUTCHours(12, 0, 0, 0);
    const endDate = new Date(startDate);
    endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);

    const contractRes = await apiRequest(request, 'POST', '/contracts', founderTenantToken, {
      deal_id: rentalDealId,
      type: 'locacao',
      content: `Contrato de Locação E2E ${runTag}`,
      start_date: startDate.toISOString(),
      end_date: endDate.toISOString(),
      value: 3000,
      commission_pct: 20, // R$600 total -> R$420 corretor (70%) + R$180 fundador (30%)
      signatories: [
        {
          id: founder.accountId,
          name: 'Patrícia Proprietária Teste',
          email: founder.email,
          role: 'locador',
        },
      ],
    });
    await expectOk(contractRes, 'create rental contract');
    rentalContractId = (await responseData<{ id: string }>(contractRes)).id;
    cleanup.track(`/contracts/${rentalContractId}`, founderTenantToken);

    const signRes = await apiRequest(request, 'POST', `/contracts/${rentalContractId}/sign`, founderTenantToken, {
      signatory_id: founder.accountId,
      signature: 'Assinatura Locador E2E',
    });
    await expectOk(signRes, 'sign rental contract');
    expect((await responseData<{ status: string }>(signRes)).status).toBe('SIGNED');

    const config = await poll(
      async () => {
        const res = await apiRequest(
          request,
          'GET',
          `/rental-charge-configs/by-contract/${rentalContractId}`,
          founderTenantToken,
        );
        await expectOk(res, 'poll rental-charge-config');
        return responseData<RentalChargeConfig | null>(res);
      },
      (v) => v?.contract_id === rentalContractId,
      'rental charge config after contract.signed',
    );
    rentalConfigId = config!.id;

    // Sem caixa recebido -> 0 owner transfers
    const preCashTransfersRes = await apiRequest(
      request,
      'GET',
      `/transfers?contract_id=${rentalContractId}`,
      founderTenantToken,
    );
    await expectOk(preCashTransfersRes, 'list transfers before cash');
    expect((await responseData<OwnerTransfer[]>(preCashTransfersRes)).length).toBe(0);

    // Comissões do rateio (70% corretor convidado + 30% fundador)
    const commissions = await poll(
      async () => {
        const res = await apiRequest(request, 'GET', `/commissions/by-deal/${rentalDealId}`, founderTenantToken);
        await expectOk(res, 'poll deal commissions');
        return responseData<CommissionItem[]>(res);
      },
      (items) => items.length >= 2,
      'deal commissions materialized by contract.signed',
    );
    const brokerComm = commissions.find((c) => c.broker_id === brokerAccountId);
    const founderComm = commissions.find((c) => c.broker_id === founder.accountId);
    expect(brokerComm?.amount).toBeCloseTo(420, 2);
    expect(founderComm?.amount).toBeCloseTo(180, 2);

    // Ordens de pagamento nascem bloqueadas até funding completo (409 Conflict se tentar aprovar antes do caixa)
    const payouts = await poll(
      async () => {
        const res = await apiRequest(
          request,
          'GET',
          `/payout-orders?contract_id=${rentalContractId}`,
          founderTenantToken,
        );
        await expectOk(res, 'poll rental payout orders');
        return responseData<PayoutOrderItem[]>(res);
      },
      (items) => items.length >= 2,
      'rental broker payout orders',
    );
    const brokerPayout = payouts.find((p) => p.recipient_id === brokerAccountId);
    expect(brokerPayout).toBeDefined();
    expect(brokerPayout!.amount_cents).toBe(42000);
    expect(brokerPayout!.funding_required_cents).toBe(42000);
    brokerRentPayoutId = brokerPayout!.id;

    const blockedApproveRes = await apiRequest(
      request,
      'POST',
      `/payout-orders/${brokerRentPayoutId}/approve`,
      founderTenantToken,
    );
    expect(blockedApproveRes.status()).toBe(409);
  });

  test('6. Fluxo financeiro de locação: cobrança, parcial idempotente, quitação, repasse e payout', async ({ request }) => {
    const preChargesRes = await apiRequest(
      request,
      'GET',
      `/charges?contract_id=${rentalContractId}&limit=50`,
      founderTenantToken,
    );
    await expectOk(preChargesRes, 'list rental charges materialized at signing');
    const preCharges = await responseData<FinancialCharge[]>(preChargesRes);
    expect(preCharges.length).toBeGreaterThan(0);

    // Rechamada de generate-charges deve ser idempotente (0 duplicatas quando já materializadas)
    const genRes = await apiRequest(
      request,
      'POST',
      `/rental-charge-configs/${rentalConfigId}/generate-charges`,
      founderTenantToken,
    );
    await expectOk(genRes, 'idempotent generate rental charges');
    expect((await responseData<{ charges_created: number }>(genRes)).charges_created).toBe(0);

    const chargesRes = await apiRequest(request, 'GET', `/charges?contract_id=${rentalContractId}&limit=50`, founderTenantToken);
    await expectOk(chargesRes, 'list rental charges');
    const charges = (await responseData<FinancialCharge[]>(chargesRes)).sort((a, b) =>
      (a.due_date || a.reference_month || a.id).localeCompare(b.due_date || b.reference_month || b.id),
    );
    expect(charges).toHaveLength(preCharges.length);
    rentChargeId = charges[0].id;
    rentChargeTotal = charges[0].total_amount;
    rentPartialPayment = Math.floor((rentChargeTotal * 100) / 2) / 100;

    // 6A. Recebimento parcial (PIX) + retry com mesma Idempotency-Key
    const partialKey = `e2e-rent-partial-${runTag}`;
    const partialRes = await postWithIdempotency(request, `/charges/${rentChargeId}/pay`, founderTenantToken, partialKey, {
      payment_method: 'PIX',
      paid_amount: rentPartialPayment,
    });
    await expectOk(partialRes, 'record partial rent payment');
    const partialCharge = await responseData<FinancialCharge>(partialRes);
    expect(partialCharge.status).toBe('PARTIALLY_PAID');
    expect(partialCharge.paid_amount).toBe(rentPartialPayment);
    expect(partialCharge.payments).toHaveLength(1);

    const retryPartialRes = await postWithIdempotency(request, `/charges/${rentChargeId}/pay`, founderTenantToken, partialKey, {
      payment_method: 'PIX',
      paid_amount: rentPartialPayment,
    });
    await expectOk(retryPartialRes, 'idempotent retry partial rent payment');
    expect((await responseData<FinancialCharge>(retryPartialRes)).payments).toHaveLength(1);

    // DRE parcial deve refletir apenas a receita reconhecida da imobiliária (taxa adm 10% + intermediação 20%=R$600; restante é owner_payable)
    const dreFrom = new Date(Date.now() - 120_000).toISOString();
    const dreTo = new Date(Date.now() + 120_000).toISOString();
    const partialDreRes = await apiRequest(
      request,
      'GET',
      `/reports/financial/dre?from=${encodeURIComponent(dreFrom)}&to=${encodeURIComponent(dreTo)}`,
      financeTenantToken,
    );
    await expectOk(partialDreRes, 'partial DRE check as financeiro');
    const partialDre = await responseData<{ revenue: CategoryBucket[] }>(partialDreRes);
    const expectedPartialRentDreCents = Math.round(rentPartialPayment * 100 * 0.1) + 60000;
    expect(partialDre.revenue.find((b) => b.category === 'RENT')?.total_cents).toBe(
      expectedPartialRentDreCents,
    );

    // 6B. Usuário Financeiro (adicionado na Etapa 3B) realiza quitação manual com comprovante
    const remaining = Math.round((rentChargeTotal - rentPartialPayment) * 100) / 100;
    const settleRes = await postWithIdempotency(
      request,
      `/charges/${rentChargeId}/reconcile-manual`,
      financeTenantToken,
      `e2e-rent-settle-${runTag}`,
      {
        payment_method: 'TED',
        paid_amount: remaining,
        paid_at: new Date().toISOString(),
        proof_url: E2E_PROOF_URL,
        note: 'Quitação via membro financeiro E2E',
      },
    );
    await expectOk(settleRes, 'manual reconcile remaining rent balance');
    const settledCharge = await responseData<FinancialCharge>(settleRes);
    expect(settledCharge.status).toBe('PAID');
    expect(settledCharge.paid_amount).toBe(rentChargeTotal);
    expect(settledCharge.payments).toHaveLength(2);

    // Recibo PDF da cobrança
    const chargeReceiptRes = await apiRequest(request, 'GET', `/charges/${rentChargeId}/receipt`, financeTenantToken);
    expect(chargeReceiptRes.status()).toBe(200);
    expect(chargeReceiptRes.headers()['content-type'] || '').toContain('application/pdf');

    // 6C. Repasse ao Proprietário: poll -> RBAC negando corretor (403) -> Aprovar -> Processar -> Recibo PDF
    const transfer = await poll(
      async () => {
        const res = await apiRequest(request, 'GET', `/transfers?contract_id=${rentalContractId}`, financeTenantToken);
        await expectOk(res, 'poll owner transfer');
        return (await responseData<OwnerTransfer[]>(res)).find((t) => t.source_charge_id === rentChargeId);
      },
      (t) => t !== undefined,
      'owner transfer after rent settlement',
    );
    rentTransferId = transfer!.id;
    expect(transfer!.gross_rent).toBe(rentChargeTotal);

    const brokerApproveTransferAttempt = await apiRequest(
      request,
      'POST',
      `/transfers/${rentTransferId}/approve`,
      brokerTenantToken,
    );
    expect(brokerApproveTransferAttempt.status()).toBe(403);

    const approveTransferRes = await apiRequest(
      request,
      'POST',
      `/transfers/${rentTransferId}/approve`,
      founderTenantToken,
    );
    await expectOk(approveTransferRes, 'approve owner transfer');
    expect((await responseData<OwnerTransfer>(approveTransferRes)).status).toBe('APPROVED');

    const processTransferRes = await apiRequest(
      request,
      'POST',
      `/transfers/${rentTransferId}/process`,
      financeTenantToken,
      { proof_url: E2E_PROOF_URL, note: 'Repasse liquidado na bateria E2E' },
    );
    await expectOk(processTransferRes, 'process owner transfer');
    expect(['PAID', 'PROCESSED', 'COMPLETED']).toContain(
      (await responseData<OwnerTransfer>(processTransferRes)).status,
    );

    const transferReceiptRes = await apiRequest(request, 'GET', `/transfers/${rentTransferId}/receipt`, financeTenantToken);
    expect(transferReceiptRes.status()).toBe(200);
    expect(transferReceiptRes.headers()['content-type'] || '').toContain('application/pdf');

    // 6D. Payout Order da comissão do corretor convidado -> funding liberado -> Aprovar -> Marcar Pago
    const fundedPayout = await poll(
      async () => {
        const res = await apiRequest(request, 'GET', `/payout-orders/${brokerRentPayoutId}`, founderTenantToken);
        await expectOk(res, 'poll funded broker payout');
        return responseData<PayoutOrderItem>(res);
      },
      (order) => (order.funded_amount_cents ?? 0) >= (order.funding_required_cents ?? 0),
      'broker payout funding release after rent settlement',
    );
    expect(fundedPayout.funded_amount_cents).toBeGreaterThanOrEqual(42000);

    const approvePayoutRes = await apiRequest(
      request,
      'POST',
      `/payout-orders/${brokerRentPayoutId}/approve`,
      founderTenantToken,
    );
    await expectOk(approvePayoutRes, 'approve broker payout order');
    expect((await responseData<PayoutOrderItem>(approvePayoutRes)).status).toBe('APPROVED');

    const payPayoutRes = await apiRequest(
      request,
      'POST',
      `/payout-orders/${brokerRentPayoutId}/mark-paid`,
      financeTenantToken,
      {
        method: 'MANUAL_PIX',
        proof_url: E2E_PROOF_URL,
        proof_filename: 'comprovante-corretor.pdf',
        note: 'Comissão paga ao corretor convidado E2E',
      },
    );
    await expectOk(payPayoutRes, 'mark broker payout order paid');
    expect((await responseData<PayoutOrderItem>(payPayoutRes)).status).toBe('PAID');
  });

  test('7. Fluxo de venda com SaleBillingPlan parcelado, geração de parcelas e quitação de entrada', async ({ request }) => {
    const salePropRes = await apiRequest(request, 'POST', '/properties', founderTenantToken, {
      title: `Cobertura Venda E2E ${runTag}`,
      property_type: 'apartment',
      listing_type: 'sale',
      status: 'available',
      publication_status: 'draft',
      condition: 'new',
      address: {
        street: 'Av. Faria Lima',
        number: '2200',
        neighborhood: 'Itaim Bibi',
        city: 'São Paulo',
        state: 'São Paulo',
        state_code: 'SP',
        postal_code: '01451000',
        country: 'Brasil',
        country_code: 'BR',
      },
      pricing: {
        sale_price: { original_amount: 500000, current_amount: 500000, currency: 'BRL' },
      },
    });
    await expectOk(salePropRes, 'create sale property');
    salePropertyId = (await responseData<{ id: string }>(salePropRes)).id;
    cleanup.track(`/properties/${salePropertyId}`, founderTenantToken);

    const buyerRes = await apiRequest(request, 'POST', '/leads', founderTenantToken, {
      name: 'Roberto Comprador Teste',
      email: `buyer-${runTag}@suitee-e2e.invalid`,
      phone: '11988883333',
      source: 'PORTAL',
      status: 'NEW',
      role: 'buyer',
    });
    await expectOk(buyerRes, 'create buyer lead');
    buyerLeadId = (await responseData<{ id: string }>(buyerRes)).id;
    cleanup.track(`/leads/${buyerLeadId}`, founderTenantToken);

    const saleDealRes = await apiRequest(request, 'POST', '/deals', founderTenantToken, {
      type: 'SALE',
      property_id: salePropertyId,
      customer_id: buyerLeadId,
      lead_id: buyerLeadId,
      owner_id: ownerLeadId,
      broker_id: brokerAccountId,
      value: 500000,
      broker_participations: [
        { broker_id: brokerAccountId, role: 'fechamento', percentage: 70 },
        { broker_id: founder.accountId, role: 'captador', percentage: 30 },
      ],
    });
    await expectOk(saleDealRes, 'create sale deal');
    saleDealId = (await responseData<{ id: string }>(saleDealRes)).id;
    cleanup.track(`/deals/${saleDealId}`, founderTenantToken);

    const saleSplitRes = await apiRequest(
      request,
      'PUT',
      `/deals/${saleDealId}/broker-participations`,
      founderTenantToken,
      {
        commission: 6,
        participations: [
          { broker_id: brokerAccountId, role: 'fechamento', percentage: 70 },
          { broker_id: founder.accountId, role: 'captador', percentage: 30 },
        ],
      },
    );
    await expectOk(saleSplitRes, 'set sale deal commission and broker participations');

    // Salva draft pré-assinatura de parcelamento (Entrada 100k + 4x 100k = 500k)
    const firstDue = new Date(Date.now() + 7 * 86_400_000);
    const draftRes = await apiRequest(
      request,
      'POST',
      `/sale-billing-plans/drafts/deals/${saleDealId}`,
      founderTenantToken,
      {
        mode: 'INSTALLMENTS',
        total_amount: 500000,
        down_payment_amount: 100000,
        installment_amount: 100000,
        installment_count: 4,
        first_due_date: firstDue.toISOString(),
        recurrence_interval_days: 30,
      },
    );
    await expectOk(draftRes, 'save pre-signing sale billing plan draft');

    const startDate = new Date();
    const saleContractRes = await apiRequest(request, 'POST', '/contracts', founderTenantToken, {
      deal_id: saleDealId,
      type: 'venda',
      content: `Contrato Compra e Venda E2E ${runTag}`,
      start_date: startDate.toISOString(),
      value: 500000,
      commission_pct: 6, // R$30.000 total -> R$21.000 corretor + R$9.000 fundador
      signatories: [
        {
          id: founder.accountId,
          name: 'Patrícia Vendedora Teste',
          email: founder.email,
          role: 'vendedor',
        },
      ],
    });
    await expectOk(saleContractRes, 'create sale contract');
    saleContractId = (await responseData<{ id: string }>(saleContractRes)).id;
    cleanup.track(`/contracts/${saleContractId}`, founderTenantToken);

    const signSaleRes = await apiRequest(request, 'POST', `/contracts/${saleContractId}/sign`, founderTenantToken, {
      signatory_id: founder.accountId,
      signature: 'Assinatura Vendedor E2E',
    });
    await expectOk(signSaleRes, 'sign sale contract');
    expect((await responseData<{ status: string }>(signSaleRes)).status).toBe('SIGNED');

    const salePlan = await poll(
      async () => {
        const res = await apiRequest(
          request,
          'GET',
          `/sale-billing-plans/contracts/${saleContractId}`,
          founderTenantToken,
        );
        if (res.status() === 404) return null;
        await expectOk(res, 'poll sale billing plan');
        return responseData<SaleBillingPlan>(res);
      },
      (plan) => plan?.contract_id === saleContractId,
      'sale billing plan materialized by contract.signed',
    );
    expect(salePlan!.mode).toBe('INSTALLMENTS');
    expect(salePlan!.total_amount_cents).toBe(50000000);

    const saleCharges = await poll(
      async () => {
        const res = await apiRequest(request, 'GET', `/charges?contract_id=${saleContractId}&limit=20`, founderTenantToken);
        await expectOk(res, 'poll sale charges');
        return responseData<FinancialCharge[]>(res);
      },
      (items) => items.length === 5, // Entrada + 4 parcelas
      '5 sale billing charges',
    );
    saleCharges.sort((a, b) => (a.due_date || a.id).localeCompare(b.due_date || b.id));
    saleDownPaymentChargeId = saleCharges[0].id;
    saleDownPaymentTotal = saleCharges[0].total_amount;
    expect(saleDownPaymentTotal).toBe(100000);

    // Baixa da entrada (R$ 100.000) quita cobrança e libera funding das comissões (R$ 30.000)
    const payDownRes = await postWithIdempotency(
      request,
      `/charges/${saleDownPaymentChargeId}/pay`,
      financeTenantToken,
      `e2e-sale-down-${runTag}`,
      { payment_method: 'TED', paid_amount: saleDownPaymentTotal },
    );
    await expectOk(payDownRes, 'pay sale down payment charge');
    expect((await responseData<FinancialCharge>(payDownRes)).status).toBe('PAID');

    const saleCommissions = await poll(
      async () => {
        const res = await apiRequest(request, 'GET', `/commissions/by-deal/${saleDealId}`, founderTenantToken);
        await expectOk(res, 'poll sale commissions');
        return responseData<CommissionItem[]>(res);
      },
      (items) => items.length >= 2,
      'sale commissions',
    );
    expect(saleCommissions.find((c) => c.broker_id === brokerAccountId)?.amount).toBeCloseTo(21000, 2);
    expect(saleCommissions.find((c) => c.broker_id === founder.accountId)?.amount).toBeCloseTo(9000, 2);
  });

  test('8. Fechamento contábil, relatórios, conciliação sem erros e navegação nas telas financeiras UI', async ({ page, request }) => {
    // Ledger multi-tenant consistente
    for (const cId of [rentalContractId, saleContractId]) {
      const txRes = await apiRequest(request, 'GET', `/transactions?contract_id=${cId}&limit=100`, financeTenantToken);
      await expectOk(txRes, `list transactions for contract ${cId}`);
      const txs = await responseData<TransactionItem[]>(txRes);
      expect(txs.length).toBeGreaterThan(0);
      expect(txs.every((t) => t.tenant_id === companyId)).toBeTruthy();
    }

    // Extrato e saldo do proprietário
    const ownerBalanceRes = await apiRequest(
      request,
      'GET',
      `/owner-statements/${ownerLeadId}/balance`,
      financeTenantToken,
    );
    await expectOk(ownerBalanceRes, 'load owner statement balance');
    const now = new Date();
    const ownerStmtRes = await apiRequest(
      request,
      'GET',
      `/owner-statements/${ownerLeadId}?year=${now.getUTCFullYear()}&month=${now.getUTCMonth() + 1}`,
      financeTenantToken,
    );
    await expectOk(ownerStmtRes, 'load owner monthly statement');

    // Relatórios gerenciais (Summary, DRE, Cashflow, KPIs)
    const from = new Date(Date.now() - 15 * 60_000).toISOString();
    const to = new Date(Date.now() + 15 * 60_000).toISOString();
    const qs = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

    const summaryRes = await apiRequest(request, 'GET', `/reports/financial/summary?${qs}`, financeTenantToken);
    await expectOk(summaryRes, 'financial summary report');

    const dreRes = await apiRequest(request, 'GET', `/reports/financial/dre?${qs}`, financeTenantToken);
    await expectOk(dreRes, 'final DRE report');
    const dre = await responseData<{ revenue: CategoryBucket[] }>(dreRes);
    const expectedFullRentDreCents = Math.round(rentChargeTotal * 100 * 0.1) + 60000;
    expect(dre.revenue.find((b) => b.category === 'RENT')?.total_cents).toBe(expectedFullRentDreCents);

    const cashflowRes = await apiRequest(request, 'GET', `/reports/financial/cashflow?${qs}`, financeTenantToken);
    await expectOk(cashflowRes, 'cashflow report');

    const kpisRes = await apiRequest(request, 'GET', `/reports/financial/kpis?${qs}`, financeTenantToken);
    await expectOk(kpisRes, 'KPIs report');

    // Reconciliação sem erros contábeis
    const reconRes = await apiRequest(request, 'GET', '/reports/financial/reconciliation', financeTenantToken);
    await expectOk(reconRes, 'reconciliation dry-run report');
    const recon = await responseData<ReconciliationReport>(reconRes);
    expect(recon.dry_run).toBe(true);
    expect(recon.summary.errors).toBe(0);
    expect(recon.summary.errors + recon.summary.warnings).toBe(recon.summary.total_findings);

    // UI Financeira completa acessada pelo usuário Financeiro sem crashes/5xx
    const financeUiErrors = attachUiErrorCollector(page);
    await loginViaUi(page, financeUser.email, PASSWORD);
    await visitAuthenticatedRoute(page, '/financeiro');
    await visitAuthenticatedRoute(page, '/financeiro/cobrancas');
    await visitAuthenticatedRoute(page, '/financeiro/repasses');
    await visitAuthenticatedRoute(page, '/financeiro/comissoes');
    await visitAuthenticatedRoute(page, '/financeiro/payouts');
    await visitAuthenticatedRoute(page, '/financeiro/conciliacao');
    financeUiErrors.assertClean('Stage 8 Financial pages UI');
  });
});
