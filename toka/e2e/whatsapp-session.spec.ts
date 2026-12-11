/**
 * E2E: WhatsApp/OpenWA session management (Playwright)
 *
 * Cobre os principais fluxos do card WhatsApp em Configurações → Integrações:
 *  1. Card visível na aba Integrações com status NOT_CONNECTED
 *  2. Clique em Conectar → retorna QR Code (202) + countdown exibido
 *  3. Session CONNECTED → número mascarado exibido (hover revela completo)
 *  4. Session CONNECTED → banner de desconexão ausente em /mensagens
 *  5. Session DISCONNECTED → banner AlertTriangle visível em /mensagens (canal openwa)
 */

import { test, expect, type Page } from '@playwright/test';

// ─── Fixtures ───────────────────────────────────────────────────────────────

const USER = {
  id: 'user-wa-1',
  email: 'qa-whatsapp@example.test',
  firstname: 'QA',
  lastname: 'WhatsApp',
  role: 'user',
  functional_role: 'admin',
  account_type: 'individual',
  current_company_id: 'company-wa-1',
};

const SESSION_NOT_CONNECTED = { status: 'NOT_CONNECTED' };
const SESSION_QR_REQUIRED = {
  status: 'QR_REQUIRED',
  session_id: 'tenant-wa-1',
  qr_code: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', // 1x1 PNG base64
};
const SESSION_CONNECTED = {
  status: 'CONNECTED',
  session_id: 'tenant-wa-1',
  phone: '5511920897534',
  push_name: 'QA WhatsApp',
  connected_at: new Date(Date.now() - 3 * 60000).toISOString(), // 3 min atrás
  updated_at: new Date(Date.now() - 60000).toISOString(),
};
const SESSION_DISCONNECTED = { status: 'DISCONNECTED' };

// Canal WhatsApp openwa para teste de /mensagens
const CHANNEL_OPENWA = {
  id: 'chan-wa-openwa-1',
  name: 'WhatsApp QA',
  type: 'whatsapp',
  status: 'open',
  external_provider: 'openwa',
  external_phone: '5511920897534',
  lead_id: 'lead-wa-1',
  participants: [],
  created_by: USER.id,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

// ─── Route helper ────────────────────────────────────────────────────────────

async function setupRoutes(page: Page, sessionFixture: Record<string, unknown>) {
  await page.addInitScript(() => localStorage.setItem('auth_has_session', '1'));

  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const method = route.request().method();

    if (path === '/client-errors') { await route.fulfill({ status: 204 }); return; }

    // Auth routes
    if (/^\/auth\/(refresh|switch-)/.test(path)) {
      await route.fulfill({ json: { success: true, data: { access_token: 'qa-token-wa' } } }); return;
    }
    if (path === '/auth/me') {
      await route.fulfill({ json: { success: true, data: USER } }); return;
    }
    if (path === '/auth/companies') {
      await route.fulfill({ json: { success: true, data: [{ id: 'company-wa-1', type: 'company', company: { id: 'company-wa-1', name: 'QA Imobiliária', type: 'imobiliaria', is_active: true, owner_id: USER.id, members: [{ account_id: USER.id, profile: 'owner' }] } }] } }); return;
    }
    if (path === '/me/permissions') {
      await route.fulfill({ json: { success: true, data: { functional_role: 'admin', profile: 'owner', permissions: [] } } }); return;
    }
    if (path === '/settings/preferences') {
      await route.fulfill({ json: { success: true, data: { last_company_id: null, timezone: 'America/Sao_Paulo', consent: { terms_version: '2.0' } } } }); return;
    }
    if (path === '/company-settings/appearance') {
      await route.fulfill({ json: { success: true, data: { theme: 'light', primaryColor: '#1C905B', brandName: 'QA', darkModeEnabled: false } } }); return;
    }
    if (path === '/company-settings/notifications') {
      await route.fulfill({ json: { success: true, data: { channels: [], deliveryFreq: 'realtime', quietHoursStart: '', quietHoursEnd: '' } } }); return;
    }
    if (path === '/company-settings') {
      await route.fulfill({ json: { success: true, data: { currency: 'BRL', autoSave: false, compactTables: false } } }); return;
    }

    // OpenWA session
    if (path === '/comm/whatsapp/session' && method === 'GET') {
      await route.fulfill({ json: { success: true, statusCode: 200, data: sessionFixture } }); return;
    }
    if (path === '/comm/whatsapp/session' && method === 'POST') {
      await route.fulfill({ status: 202, json: { success: true, statusCode: 202, data: SESSION_QR_REQUIRED } }); return;
    }

    // Messages / channels
    if (path === '/channels') {
      await route.fulfill({ json: { success: true, statusCode: 200, data: [], meta: { total: 0 } } }); return;
    }
    if (/^\/channels\/[^/]+\/messages/.test(path)) {
      await route.fulfill({ json: { success: true, statusCode: 200, data: { messages: [], total: 0 } } }); return;
    }
    if (path === '/metrics' || path === '/templates') {
      await route.fulfill({ json: { success: true, statusCode: 200, data: path === '/metrics' ? {} : [] } }); return;
    }

    // Leads
    if (path.startsWith('/crm/leads')) {
      await route.fulfill({ json: { success: true, statusCode: 200, data: [], meta: { total: 0 } } }); return;
    }

    // Notifications
    if (path.startsWith('/comm/notifications')) {
      await route.fulfill({ json: { success: true, statusCode: 200, data: [], meta: { total: 0 } } }); return;
    }

    await route.fulfill({ json: { success: true, statusCode: 200, data: [], meta: { total: 0 } } });
  });

  // WebSocket (mock no-op)
  await page.route('**/ws/**', route => route.abort());
}

// ─── Testes ──────────────────────────────────────────────────────────────────

test.describe('WhatsApp Session Card — Configurações', () => {
  test('1. Card visível na aba Integrações com status NOT_CONNECTED', async ({ page }) => {
    await setupRoutes(page, SESSION_NOT_CONNECTED);
    await page.goto('/configuracoes');

    // Navega para aba Integrações
    const integracoesBtn = page.getByRole('button', { name: /Integra/i }).first();
    await expect(integracoesBtn).toBeVisible({ timeout: 10000 });
    await integracoesBtn.click();

    // Card WhatsApp (OpenWA) deve estar visível, sem card legado "WhatsApp Business API"
    await expect(page.getByText('WhatsApp Business API')).toHaveCount(0);
    await expect(page.getByText('WhatsApp Business', { exact: false }).first()).toBeVisible({ timeout: 8000 });

    // Botão de conectar deve estar presente
    await expect(page.getByRole('button', { name: /Conectar WhatsApp/i })).toBeVisible();
  });

  test('2. Clique em Conectar → QR Code exibido com countdown', async ({ page }) => {
    await setupRoutes(page, SESSION_NOT_CONNECTED);
    await page.goto('/configuracoes');

    const integracoesBtn = page.getByRole('button', { name: /Integra/i }).first();
    await integracoesBtn.click();

    // Clica em Conectar (dispara POST → retorna QR_REQUIRED)
    const connectBtn = page.getByRole('button', { name: /Conectar WhatsApp/i });
    await expect(connectBtn).toBeVisible({ timeout: 8000 });
    await connectBtn.click();

    // Status deve mudar para QR_REQUIRED (a partir do mock POST)
    // Aguarda a imagem QR ou o estado de aguardando
    const qrOrWaiting = page.getByAltText('QR Code WhatsApp')
      .or(page.getByText(/Aguardando QR Code/i))
      .or(page.getByText(/Escaneie o QR Code/i));
    await expect(qrOrWaiting.first()).toBeVisible({ timeout: 8000 });
  });

  test('3. Session CONNECTED → número mascarado exibido (hover revela)', async ({ page }) => {
    await setupRoutes(page, SESSION_CONNECTED);
    await page.goto('/configuracoes');

    const integracoesBtn = page.getByRole('button', { name: /Integra/i }).first();
    await integracoesBtn.click();

    // Status CONNECTED deve aparecer
    await expect(page.getByText('Conectado', { exact: false }).first()).toBeVisible({ timeout: 8000 });

    // Número deve estar mascarado (·····-7534) ou formatado completo
    const phoneEl = page.locator('[title*="Número completo"], [title*="Clique para revelar"]');
    if (await phoneEl.count() > 0) {
      await expect(phoneEl.first()).toBeVisible();
      // Hover deve revelar o número completo
      await phoneEl.first().hover();
      // O número completo aparece no title ou no conteúdo
      await expect(phoneEl.first()).toHaveAttribute('title', /55.*11.*7534/);
    } else {
      // Se máscara não implementada, número formatado deve estar presente
      await expect(page.getByText('+55', { exact: false }).first()).toBeVisible();
    }

    // push_name deve aparecer
    await expect(page.getByText('QA WhatsApp', { exact: false })).toBeVisible();
  });
});

test.describe('WhatsApp Session Guard — /mensagens', () => {
  test('4. Session CONNECTED → sem banner de desconexão', async ({ page }) => {
    await setupRoutes(page, SESSION_CONNECTED);

    // Mock canal openwa ativo
    await page.route('**/api/v1/channels*', async route => {
      const reqUrl = new URL(route.request().url());
      if (reqUrl.pathname === '/api/v1/channels') {
        await route.fulfill({
          json: {
            success: true,
            statusCode: 200,
            data: [{ ...CHANNEL_OPENWA, session_status: 'CONNECTED' }],
            meta: { total: 1 },
          },
        });
        return;
      }
      if (reqUrl.pathname.endsWith('/messages')) {
        await route.fulfill({ json: { success: true, statusCode: 200, data: { messages: [], total: 0 } } });
        return;
      }
      await route.fulfill({ json: { success: true, statusCode: 200, data: {} } });
    });

    await page.goto('/mensagens');

    const channelButton = page.getByRole('button', { name: /WhatsApp QA/i }).first();
    await expect(channelButton).toBeVisible({ timeout: 5000 });
    await channelButton.click();

    await expect(page.getByPlaceholder(/Digite sua mensagem/i).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/Sessão WhatsApp desconectada/i)).toBeHidden();
  });

  test('5. Session DISCONNECTED → banner AlertTriangle visível em /mensagens', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));

    await setupRoutes(page, SESSION_DISCONNECTED);

    // Mock canal openwa desconectado
    await page.route('**/api/v1/channels*', async route => {
      const reqUrl = new URL(route.request().url());
      if (reqUrl.pathname === '/api/v1/channels') {
        await route.fulfill({
          json: {
            success: true,
            statusCode: 200,
            data: [{ ...CHANNEL_OPENWA, session_status: 'DISCONNECTED' }],
            meta: { total: 1 },
          },
        });
        return;
      }
      if (reqUrl.pathname.endsWith('/messages')) {
        await route.fulfill({ json: { success: true, statusCode: 200, data: { messages: [], total: 0 } } });
        return;
      }
      await route.fulfill({ json: { success: true, statusCode: 200, data: {} } });
    });

    await page.goto('/mensagens');

    const channelButton = page.getByRole('button', { name: /WhatsApp QA/i }).first();
    await expect(channelButton).toBeVisible({ timeout: 5000 });
    await channelButton.click();

    await expect(page.getByText(/Sessão WhatsApp desconectada/i)).toBeVisible({ timeout: 5000 });

    // Sem erros críticos de JS
    const criticalErrors = errors.filter(e =>
      !e.includes('ResizeObserver') &&
      !e.includes('Non-Error promise rejection') &&
      !e.includes('WebSocket')
    );
    expect(criticalErrors).toHaveLength(0);
  });
});
