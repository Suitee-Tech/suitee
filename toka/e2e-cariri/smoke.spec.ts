import { test, expect } from '@playwright/test';
import { createTestUser } from '../e2e/fixtures/api';

test.describe.serial('Cenário 0 — Smoke de autenticação', () => {
  let email = '';
  const password = 'Test@123456';

  test.beforeAll(async ({ request }) => {
    const user = await createTestUser(request);
    email = user.email;
  });

  test('login pela UI e aterrissagem após login', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Bem-vindo de volta!' })).toBeVisible();

    await page.getByLabel('E-mail Corporativo').fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Entrar na conta' }).click();

    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
    const url = page.url();
    console.log('Landing URL:', url);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `test-results/cariri/smoke-landing.png`, fullPage: true });
  });
});
