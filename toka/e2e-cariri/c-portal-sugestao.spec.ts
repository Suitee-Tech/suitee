import { test, expect } from '@playwright/test';
import { apiRequest, data } from './support/seed';

const SUPABASE_URL = 'http://localhost:54321';
const SERVICE_ROLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

// Cria um usuário/empresa usando o token de registro (login por senha está 401).
async function setupOperator(request: any) {
  const SUF = Date.now() + '';
  const CJ = `/tmp/pw-${SUF}.txt`;
  const PW = 'Test@123456';
  const CNPJ = (() => {
    const g = (s: string) => {
      const b = String(s).replace(/\D/g, '').padStart(12, '0').slice(0, 12);
      const c = (x: string, w: number[]) => { let s2 = 0; for (let i = 0; i < x.length; i++) s2 += +x[i] * w[i]; const r = s2 % 11; return r < 2 ? 0 : 11 - r; };
      const d1 = c(b, [5,4,3,2,9,8,7,6,5,4,3,2]); const d2 = c(b + d1, [6,5,4,3,2,9,8,7,6,5,4,3,2]); return b + d1 + d2;
    };
    return g(Date.now() + '77');
  })();
  const reg = await (await request.post(`http://localhost:8080/api/v1/auth/register`, { data: { firstname: 'A', lastname: 'B', email: `adm${SUF}@test.com`, password: PW, confirm_password: PW, type: 'individual' } })).json();
  const TOK = reg.data.access_token;
  const ACC = (await (await request.get(`http://localhost:8080/api/v1/auth/me`, { headers: { Authorization: `Bearer ${TOK}` } })).json()).data.id;
  const CID = (await (await request.post(`http://localhost:8080/api/v1/companies`, { headers: { Authorization: `Bearer ${TOK}` }, data: { name: `C ${SUF}`, legal_name: `C ${SUF}`, tax_id: CNPJ, email: `c${SUF}@t.com`, phone: '11999', type: 'company', address: { street: 'R', number: '1', district: 'Ct', city: 'At', state: 'SP', zip_code: '12940000' } } })).json()).data.id;
  const CTX = (await (await request.post(`http://localhost:8080/api/v1/auth/switch-context`, { headers: { Authorization: `Bearer ${TOK}` }, data: { company_id: CID } })).json()).data.access_token || TOK;
  return { tok: CTX, acc: ACC };
}

test('Portal cliente: Sugestão do seu corretor (imóvel recomendado)', async ({ page, request }) => {
  const { tok, acc } = await setupOperator(request);
  const SUF = Date.now() + '';
  const clientEmail = `pc-${SUF}@test.com`;

  // Lead com interesse (para o match rodar) + imóvel que combina.
  const lead = await data<{ id: string }>(await apiRequest(request, 'POST', '/leads', tok, {
    name: 'Cliente Sugg', email: clientEmail, phone: '11999998888', source: 'WEBSITE',
    lead_type: 'compra_venda', status: 'NEW',
    property_interest: { listing_type: 'sale', price_range: { min: 500000, max: 1500000 }, preferred_location: 'Atibaia' },
  }));
  const prop = await data<{ id: string }>(await apiRequest(request, 'POST', '/properties', tok, {
    title: 'Casa Recomendada Sugg', status: 'published', publication_status: 'published',
    property_type: 'house', listing_type: 'sale', condition: 'used',
    address: { street: 'Rua R', number: '1', neighborhood: 'Centro', city: 'Atibaia', state: 'SP', state_code: 'SP', postal_code: '12941000', country: 'Brasil', country_code: 'BR' },
    pricing: { sale_price: { original_amount: 950000, current_amount: 950000, currency: 'BRL' } },
    owner: { id: acc, type: 'person', percentage: 100 }, broker: { id: acc }, available_for: ['sale'],
  }));
  await apiRequest(request, 'PUT', `/leads/${lead.id}/recommended-property`, tok, { property_id: prop.id });
  await apiRequest(request, 'POST', `/leads/${lead.id}/invite`, tok);

  // Login OTP do cliente via UI.
  await page.goto('http://localhost:3000/portal/login');
  await page.getByPlaceholder(/carlos@email/).first().fill(clientEmail);
  await page.getByRole('button', { name: /Enviar Código/ }).first().click();
  await page.waitForTimeout(1400);
  const code = (await (await request.post(`${SUPABASE_URL}/auth/v1/admin/generate_link`, { headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` }, data: { type: 'magiclink', email: clientEmail } })).json()).email_otp as string;
  const ver = await (await request.post('http://localhost:8080/api/v1/auth/otp/verify', { data: { contact: clientEmail, method: 'email', code } })).json();
  const token = ver?.data?.access_token;
  if (!token) { console.log('LOGIN_FAIL'); throw new Error('login failed'); }
  await page.evaluate((t) => { window.localStorage.setItem('portal_access_token', t); }, token);
  await page.goto('http://localhost:3000/portal');
  await page.waitForURL((u) => u.pathname.startsWith('/portal') && !u.pathname.includes('/login'), { timeout: 20000 });
  await page.waitForTimeout(1500);

  // Card "Sugestão do seu corretor" deve aparecer.
  await expect(page.getByText('Sugestão do seu corretor', { exact: false }).first()).toBeVisible();
  // Título do imóvel recomendado deve estar visível (se estiver entre os matches).
  const body = await page.locator('body').innerText();
  console.log('HAS_SUGGESTION=' + body.includes('Sugestão do seu corretor'));
  console.log('HAS_TITLE=' + body.includes('Casa Recomendada Sugg'));
  await page.screenshot({ path: 'test-results/cariri/verif-portal-sugestao.png', fullPage: true });

  // Agendamento: clica em "Agendar visita", preenche data/hora e solicita.
  const agendar = page.getByRole('button', { name: /Agendar visita/ }).first();
  if (await agendar.isVisible().catch(() => false)) {
    await agendar.click();
    await page.locator('input[type="date"]').fill('2026-10-15');
    await page.locator('input[type="time"]').fill('10:00');
    await page.getByRole('button', { name: /Solicitar visita/ }).first().click();
    await page.waitForTimeout(1500);
    const body2 = await page.locator('body').innerText();
    console.log('VISITA_SOLICITADA=' + body2.includes('Visita solicitada'));
    console.log('BR_DATE=' + body2.includes('15/10/2026 10:00'));
    await page.screenshot({ path: 'test-results/cariri/verif-portal-visita.png', fullPage: true });
  }
});
