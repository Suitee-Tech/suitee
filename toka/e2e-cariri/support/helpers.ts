import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Test@123456';

/**
 * Aceita o modal de Política de Privacidade quando presente (bloqueia a
 * navegação após o primeiro login de um usuário novo).
 */
export async function acceptPrivacyIfPresent(page: Page) {
  const accept = page.getByRole('button', { name: 'Li e concordo' });
  try {
    await accept.waitFor({ state: 'visible', timeout: 8000 });
    await accept.click();
    // Aguarda o modal fechar.
    await expect(accept).toBeHidden({ timeout: 8000 });
  } catch {
    // Modal ausente — nada a fazer.
  }
}

/**
 * Efetua login pela UI e aguarda sair de /login. Retorna a URL de destino.
 */
export async function loginViaUI(page: Page, email: string, password: string = PASSWORD) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Bem-vindo de volta!' })).toBeVisible();

  await page.getByLabel('E-mail Corporativo').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar na conta' }).click();

  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
  // Espera o bootstrap do contexto (não fica mais em loading).
  await page.waitForTimeout(1500);
  await acceptPrivacyIfPresent(page);
  return page.url();
}

/**
 * Navega até uma rota interna protegida e espera a aplicação estabilizar.
 * O modal de privacidade pode reaparecer após uma navegação completa (hard-load),
 * então o aceite é tratado aqui também.
 */
export async function gotoApp(page: Page, path: string) {
  await page.goto(path);
  await page.waitForTimeout(1200);
  await acceptPrivacyIfPresent(page);
}
