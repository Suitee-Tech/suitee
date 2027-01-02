import { expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { apiRequest, generateValidCnpj } from './api';

export const FULLSTACK_BASE_URL = (process.env.E2E_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
export const FULLSTACK_API_URL = (process.env.E2E_API_URL || 'http://localhost:8080/api/v1').replace(/\/$/, '');

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * Prevents mutable financial E2E runs from accidentally targeting shared
 * staging/beta/production environments without explicit isolation flags.
 */
export function assertSafeFullStackTarget(): void {
  const apiHost = new URL(FULLSTACK_API_URL).hostname;
  const baseHost = new URL(FULLSTACK_BASE_URL).hostname;
  const isLoopback = LOOPBACK_HOSTS.has(apiHost) && LOOPBACK_HOSTS.has(baseHost);
  const isolatedOptIn =
    process.env.E2E_MUTABLE_FINANCIAL === '1' && process.env.E2E_ISOLATED_DATABASE === '1';

  if (!isLoopback && !isolatedOptIn) {
    throw new Error(
      `Refusing to run mutable full-stack E2E against non-loopback targets (${FULLSTACK_BASE_URL}, ${FULLSTACK_API_URL}) without E2E_MUTABLE_FINANCIAL=1 and E2E_ISOLATED_DATABASE=1.`,
    );
  }
}

let sequenceCounter = 0;

/** Returns a collision-resistant suffix for ephemeral tenants and accounts. */
export function uniqueSuffix(prefix = 'e2e'): string {
  sequenceCounter += 1;
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${Date.now()}-${sequenceCounter}-${rand}`;
}

export async function expectOk(response: APIResponse, operation: string): Promise<void> {
  if (!response.ok()) {
    throw new Error(`${operation}: HTTP ${response.status()} ${await response.text()}`);
  }
}

export async function responseData<T>(response: APIResponse): Promise<T> {
  const body = (await response.json()) as { data?: T };
  return body.data as T;
}

const TRANSIENT_SERVER_STATUSES = new Set([500, 502, 503, 504]);

export async function postWithIdempotency(
  request: APIRequestContext,
  path: string,
  token: string,
  idempotencyKey: string,
  data: Record<string, unknown>,
): Promise<APIResponse> {
  // Safe to retry on transient 5xx/timeouts because callers supply a stable Idempotency-Key.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const res = await request.post(`${FULLSTACK_API_URL}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': idempotencyKey,
      },
      data,
    });
    if (!TRANSIENT_SERVER_STATUSES.has(res.status()) || attempt === 2) {
      return res;
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  throw new Error(`postWithIdempotency ${path}: unreachable retry exit`);
}

export async function poll<T>(
  read: () => Promise<T>,
  ready: (value: T) => boolean,
  description: string,
  timeoutMs = 25_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let latest: T;
  do {
    latest = await read();
    if (ready(latest)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 400));
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}; latest=${JSON.stringify(latest!)}`);
}

export interface RegisteredAccount {
  email: string;
  password: string;
  firstname: string;
  lastname: string;
  accountId: string;
  token: string;
  refreshToken: string;
}

export interface TenantMemberSession extends RegisteredAccount {
  companyId: string;
  tenantToken: string;
}

function extractRefreshTokenCookie(response: APIResponse): string {
  for (const h of response.headersArray()) {
    if (h.name.toLowerCase() !== 'set-cookie') continue;
    const match = /(?:^|;\s*)refresh_token=([^;]+)/.exec(h.value);
    if (match?.[1]) {
      return decodeURIComponent(match[1]);
    }
  }
  return '';
}

async function postAuthWithRetry(
  request: APIRequestContext,
  path: string,
  data: Record<string, unknown>,
  operation: string,
  allowAlreadyRegisteredAfter5xx = false,
): Promise<APIResponse | null> {
  let sawTransient5xx = false;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const res = await request.post(`${FULLSTACK_API_URL}${path}`, { data });
    if (res.ok()) {
      return res;
    }
    if (allowAlreadyRegisteredAfter5xx && sawTransient5xx && (res.status() === 409 || res.status() === 422)) {
      // A timed-out first GoTrue create may still commit asynchronously before retry.
      return null;
    }
    if (!TRANSIENT_SERVER_STATUSES.has(res.status()) || attempt === 2) {
      await expectOk(res, operation);
    }
    sawTransient5xx = true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${operation}: unreachable retry exit`);
}

export async function loginAccountSession(
  request: APIRequestContext,
  opts: { email: string; password: string; firstname?: string; lastname?: string },
): Promise<RegisteredAccount> {
  const loginRes = await postAuthWithRetry(
    request,
    '/auth/login',
    { email: opts.email, password: opts.password },
    `login ${opts.email}`,
  );
  if (!loginRes) {
    throw new Error(`Missing login response for ${opts.email}`);
  }
  const loginBody = await responseData<{ access_token?: string }>(loginRes);
  const token = loginBody?.access_token ?? '';
  if (!token) {
    throw new Error(`Missing access_token in /auth/login for ${opts.email}`);
  }
  const refreshToken = extractRefreshTokenCookie(loginRes);

  const meRes = await apiRequest(request, 'GET', '/auth/me', token);
  await expectOk(meRes, `auth/me ${opts.email}`);
  const me = await responseData<{ id: string; email: string; firstname?: string; lastname?: string }>(meRes);
  if (!me?.id) {
    throw new Error(`Missing account id in /auth/me for ${opts.email}`);
  }

  return {
    email: opts.email,
    password: opts.password,
    firstname: opts.firstname ?? me.firstname ?? '',
    lastname: opts.lastname ?? me.lastname ?? '',
    accountId: me.id,
    token,
    refreshToken,
  };
}

export async function registerAndLoginAccount(
  request: APIRequestContext,
  opts: { email: string; password: string; firstname: string; lastname: string },
): Promise<RegisteredAccount> {
  await postAuthWithRetry(
    request,
    '/auth/register',
    {
      firstname: opts.firstname,
      lastname: opts.lastname,
      email: opts.email,
      password: opts.password,
      confirm_password: opts.password,
      type: 'individual',
    },
    `register ${opts.email}`,
    true,
  );

  return loginAccountSession(request, opts);
}

export async function switchCompanyContext(
  request: APIRequestContext,
  sessionOrToken: RegisteredAccount | string,
  companyId: string,
  explicitRefreshToken?: string,
): Promise<string> {
  const accessToken = typeof sessionOrToken === 'string' ? sessionOrToken : sessionOrToken.token;
  const refreshToken =
    explicitRefreshToken || (typeof sessionOrToken === 'string' ? '' : sessionOrToken.refreshToken);

  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (refreshToken) {
    // toca-auth reads refresh_token strictly from the HttpOnly cookie; Playwright
    // creates a fresh APIRequestContext cookie jar per test, so forward it explicitly.
    headers.Cookie = `refresh_token=${encodeURIComponent(refreshToken)}`;
  }

  const res = await request.post(`${FULLSTACK_API_URL}/auth/switch-context`, {
    headers,
    data: { company_id: companyId },
  });
  await expectOk(res, `switch-context ${companyId}`);
  const body = await responseData<{ access_token?: string }>(res);
  if (!body?.access_token) {
    throw new Error(`Missing access_token from switch-context for company ${companyId}`);
  }
  const nextRefresh = extractRefreshTokenCookie(res);
  if (typeof sessionOrToken !== 'string' && nextRefresh) {
    sessionOrToken.refreshToken = nextRefresh;
  }
  return body.access_token;
}

export async function createCompanyAndActivate(
  request: APIRequestContext,
  founder: RegisteredAccount,
  companyName: string,
): Promise<{ companyId: string; tenantToken: string; taxId: string }> {
  const taxId = generateValidCnpj();
  const res = await apiRequest(request, 'POST', '/companies', founder.token, {
    name: companyName,
    legal_name: `${companyName} LTDA`,
    tax_id: taxId,
    email: `empresa-${uniqueSuffix('corp')}@suitee-e2e.invalid`,
    phone: '11999990000',
    type: 'company',
    address: {
      street: 'Av. Paulista',
      number: '1500',
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      zip_code: '01310-200',
    },
  });
  await expectOk(res, `create company ${companyName}`);
  const created = await responseData<{ id: string }>(res);
  if (!created?.id) {
    throw new Error('Company creation returned empty id');
  }

  const tenantToken = await switchCompanyContext(request, founder, created.id);
  return { companyId: created.id, tenantToken, taxId };
}

export interface InvitationResult {
  id: string;
  email: string;
  role: string;
  status: string;
  token: string;
}

export async function createCompanyInvitation(
  request: APIRequestContext,
  adminToken: string,
  companyId: string,
  opts: { email: string; name: string; role: string },
): Promise<InvitationResult> {
  const res = await apiRequest(request, 'POST', `/companies/${companyId}/invite`, adminToken, opts);
  await expectOk(res, `invite ${opts.email}`);
  const invite = await responseData<InvitationResult>(res);
  if (!invite?.token) {
    throw new Error(`Invitation for ${opts.email} did not return token`);
  }
  return invite;
}

export interface CompanyMemberDTO {
  id?: string;
  account_id?: string;
  email?: string;
  name?: string;
  profile?: string;
  functional_role?: string;
  is_active?: boolean;
}

export async function listCompanyMembers(
  request: APIRequestContext,
  token: string,
  companyId: string,
): Promise<CompanyMemberDTO[]> {
  const res = await apiRequest(request, 'GET', `/companies/${companyId}/members`, token);
  await expectOk(res, `list members ${companyId}`);
  return responseData<CompanyMemberDTO[]>(res);
}

/** Registers a company member in CRM brokers so deal commission splits can reference their account id. */
export async function ensureBrokerProfile(
  request: APIRequestContext,
  tenantToken: string,
  opts: { id: string; name: string; role: string; email: string },
): Promise<void> {
  const res = await apiRequest(request, 'POST', '/brokers', tenantToken, {
    id: opts.id,
    name: opts.name,
    role: opts.role,
    email: opts.email,
    active: true,
  });
  if (res.status() === 409) return;
  await expectOk(res, `create broker profile ${opts.email}`);
}

export interface UiErrorCollector {
  pageErrors: string[];
  consoleErrors: string[];
  serverFailures: string[];
  assertClean: (contextLabel: string) => void;
}

/** Captures fatal browser errors and 5xx backend responses during UI journeys. */
export function attachUiErrorCollector(page: Page): UiErrorCollector {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const serverFailures: string[] = [];
  let sawOptionalBroker404 = false;

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // ProfileTab queries GET /brokers/:id which legitimately 404s for non-broker owners.
      const isOptional404Log =
        sawOptionalBroker404 &&
        (text.includes('status of 404 (Not Found)') ||
          (text.includes('[ClientError]') && text.includes('"status":404')));
      if (!isOptional404Log) {
        consoleErrors.push(text);
      }
    }
  });
  page.on('response', (res) => {
    if (res.status() === 404 && /\/api\/v1\/brokers\/[^/]+$/.test(new URL(res.url()).pathname)) {
      sawOptionalBroker404 = true;
    }
    if (res.status() >= 500) {
      serverFailures.push(`${res.status()} ${res.url()}`);
    }
  });

  return {
    pageErrors,
    consoleErrors,
    serverFailures,
    assertClean: (contextLabel: string) => {
      expect(pageErrors, `${contextLabel}: uncaught pageerror`).toEqual([]);
      expect(consoleErrors, `${contextLabel}: console.error`).toEqual([]);
      expect(serverFailures, `${contextLabel}: HTTP 5xx`).toEqual([]);
    },
  };
}

async function acceptTermsIfPrompted(page: Page): Promise<void> {
  const acceptBtn = page.getByRole('button', { name: 'Aceitar Termos e continuar' });
  const visible = await acceptBtn
    .waitFor({ state: 'visible', timeout: 2_000 })
    .then(() => true)
    .catch(() => false);
  if (!visible) return;
  const patchPromise = page
    .waitForResponse((res) => res.url().includes('/settings/preferences') && res.request().method() === 'PATCH', {
      timeout: 10_000,
    })
    .catch(() => null);
  await acceptBtn.click();
  await patchPromise;
  await acceptBtn.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
}

/** Logs into the UI through /login using real form inputs and verifies entry. */
export async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto(`${FULLSTACK_BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-email').waitFor({ state: 'visible' });
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Entrar na conta' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });
  await acceptTermsIfPrompted(page);
}

/** Visits an authenticated route and confirms the SPA renders non-empty UI cleanly. */
export async function visitAuthenticatedRoute(
  page: Page,
  path: string,
  expectedText?: RegExp,
): Promise<void> {
  await page.goto(`${FULLSTACK_BASE_URL}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await acceptTermsIfPrompted(page);
  await expect(page).not.toHaveURL(/\/login$/);
  await expect(page.locator('body')).not.toBeEmpty();
  if (expectedText) {
    await expect(page.locator('body')).toContainText(expectedText, { timeout: 15_000 });
  }
}

export class CleanupRegistry {
  private readonly items: Array<{ path: string; token: string }> = [];

  track(path: string, token: string): void {
    this.items.push({ path, token });
  }

  async flush(request: APIRequestContext): Promise<void> {
    // Delete in reverse creation order so downstream entities (contracts -> deals -> properties/leads) clean cleanly.
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const { path, token } = this.items[i];
      await apiRequest(request, 'DELETE', path, token).catch(() => {});
    }
  }
}
