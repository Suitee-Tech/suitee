import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Test@123456';

// Última sessão (e-mail/senha) usada no login, para o `gotoApp` reautenticar
// automaticamente caso a sessão seja perdida (refresh token single-use do
// Supabase consumido em hard-reload) e a navegação caia de volta em /login.
let lastSession: { email: string; password: string } | null = null;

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
  lastSession = { email, password };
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
 *
 * Tolerante a perda de sessão: se o hard-reload consumir o refresh token (single
 * use) e a aplicação cair em /login, reautentica automaticamente e tenta de novo.
 */
export async function gotoApp(page: Page, path: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.goto(path);
    await page.waitForTimeout(1200);
    if (page.url().includes('/login') && lastSession) {
      await loginViaUI(page, lastSession.email, lastSession.password);
      continue;
    }
    await acceptPrivacyIfPresent(page);
    return;
  }
}
