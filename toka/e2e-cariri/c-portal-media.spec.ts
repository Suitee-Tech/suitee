import { test, expect } from '@playwright/test';
import { apiRequest, data } from './support/seed';

const SUPABASE_URL = 'http://localhost:54321';
const SERVICE_ROLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

async function setupOperator(request: any) {
  const SUF = Date.now() + '';
  const CJ = `/tmp/pw-media-${SUF}.txt`;
  const PW = 'Test@123456';
  const CNPJ = (() => { const g = (s: string) => { const b = String(s).replace(/\D/g, '').padStart(12, '0').slice(0, 12); const c = (x: string, w: number[]) => { let s2 = 0; for (let i = 0; i < x.length; i++) s2 += +x[i] * w[i]; const r = s2 % 11; return r < 2 ? 0 : 11 - r; }; const d1 = c(b, [5,4,3,2,9,8,7,6,5,4,3,2]); const d2 = c(b + d1, [6,5,4,3,2,9,8,7,6,5,4,3,2]); return b + d1 + d2; }; return g(Date.now() + '44'); })();
  const reg = await (await request.post(`http://localhost:8080/api/v1/auth/register`, { data: { firstname: 'A', lastname: 'B', email: `adm${SUF}@test.com`, password: PW, confirm_password: PW, type: 'individual' } })).json();
  const TOK = reg.data.access_token;
  const ACC = (await (await request.get(`http://localhost:8080/api/v1/auth/me`, { headers: { Authorization: `Bearer ${TOK}` } })).json()).data.id;
  const CID = (await (await request.post(`http://localhost:8080/api/v1/companies`, { headers: { Authorization: `Bearer ${TOK}` }, data: { name: `C ${SUF}`, legal_name: `C ${SUF}`, tax_id: CNPJ, email: `c${SUF}@t.com`, phone: '11999', type: 'company', address: { street: 'R', number: '1', district: 'Ct', city: 'At', state: 'SP', zip_code: '12940000' } } })).json()).data.id;
  const CTX = (await (await request.post(`http://localhost:8080/api/v1/auth/switch-context`, { headers: { Authorization: `Bearer ${TOK}` }, data: { company_id: CID } })).json()).data.access_token || TOK;
  return { tok: CTX, acc: ACC };
}

test('Portal: mídia + reação específica + resposta no chat', async ({ page, request }) => {
  const { tok, acc } = await setupOperator(request);
  const SUF = Date.now() + '';
  const clientEmail = `md-${SUF}@test.com`;
  const lead = await data<{ id: string }>(await apiRequest(request, 'POST', '/leads', tok, {
    name: 'Cliente Media', email: clientEmail, phone: '11999998888', source: 'WEBSITE',
    lead_type: 'compra_venda', status: 'NEW', assigned_broker_id: acc,
  }));
  await apiRequest(request, 'POST', `/leads/${lead.id}/invite`, tok);

  // OTP + token via API
  await apiRequest(request, 'POST', '/auth/otp/request', undefined, { contact: clientEmail, method: 'email' });
  await page.waitForTimeout(1000);
  const gen = await (await request.post(`${SUPABASE_URL}/auth/v1/admin/generate_link`, { headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` }, data: { type: 'magiclink', email: clientEmail } })).json();
  const ver = await (await request.post(`http://localhost:8080/api/v1/auth/otp/verify`, { data: { contact: clientEmail, method: 'email', code: gen.email_otp } })).json();
  const token = ver?.data?.access_token;
  if (!token) { console.log('LOGIN_FAIL'); throw new Error('login failed'); }

  // Canal direto
  const ch = await (await request.post(`http://localhost:8080/api/v1/client-portal/leads/${lead.id}/channel`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const channelId = ch?.data?.channel_id;
  console.log('channel=' + channelId);

  // Upload de uma imagem (PNG 1x1) + mensagem com anexo
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
  const up = await request.post(`http://localhost:8080/api/v1/channels/${channelId}/messages/upload`, {
    headers: { Authorization: `Bearer ${token}` },
    multipart: { file: { name: 'foto.png', mimeType: 'image/png', buffer: png } },
  });
  const upJson = await up.json();
  console.log('upload=' + JSON.stringify(upJson).slice(0, 120));
  const attUrl = upJson?.data?.url || upJson?.data?.data?.url || (upJson?.data?.attachment?.url) || '';
  const m1 = await (await request.post(`http://localhost:8080/api/v1/channels/${channelId}/messages`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { content: 'Olha essa imagem do imóvel!', attachments: attUrl ? [{ name: 'foto.png', url: attUrl, type: 'image/png', size: png.length }] : undefined },
  })).json();
  const msg1 = m1?.data?.id;
  console.log('msg1=' + msg1);
  // Reação específica na msg1
  await request.post(`http://localhost:8080/api/v1/channels/${channelId}/messages/${msg1}/reactions`, { headers: { Authorization: `Bearer ${token}` }, data: { emoji: '🔥' } });
  // Outra mensagem sem reação (para provar que a reação é só na msg1)
  const m2 = await (await request.post(`http://localhost:8080/api/v1/channels/${channelId}/messages`, { headers: { Authorization: `Bearer ${token}` }, data: { content: 'Mensagem sem reação' } })).json();
  // Resposta (reply) para a msg1
  await request.post(`http://localhost:8080/api/v1/channels/${channelId}/messages`, { headers: { Authorization: `Bearer ${token}` }, data: { content: 'Respondendo a imagem', reply_to_id: msg1 } });

  // Login via token + navegação
  await page.addInitScript((t) => { window.localStorage.setItem('portal_access_token', t); }, token);
  await page.goto(`http://localhost:3000/portal/mensagens?channel=${channelId}`);
  await page.waitForURL(/mensagens/, { timeout: 20000 });
  await page.waitForTimeout(3500);
  const body = await page.locator('body').innerText();
  console.log('IMG_PREVIEW=' + body.includes('foto.png') + '| has img=' + (await page.locator('img[src*="toca-message-attachments"]').count()));
  console.log('REACTION=' + body.includes('🔥'));
  console.log('REPLY=' + body.includes('Respondendo a imagem'));
  console.log('NO_REACTION_ON_OTHER=' + (body.match(/Mensagem sem reação/g)?.length === 1));
  await page.screenshot({ path: 'test-results/cariri/verif-chat-media.png', fullPage: true });
});
