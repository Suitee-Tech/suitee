import { test, expect, Page } from '@playwright/test';

const EMAIL_TAKEN = 'ja-existe@example.com';
const PHONE_TAKEN_DIGITS = '11912345678';

// Mock both check endpoints. By default email/phone are available; specific values are flagged as taken.
async function mockAvailability(page: Page) {
  await page.route(/\/api\/v1\/auth\/check-email\b.*/, async (route) => {
    const url = new URL(route.request().url());
    const email = (url.searchParams.get('email') || '').toLowerCase();
    const available = email !== EMAIL_TAKEN;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, message: 'ok', statusCode: 200, data: { available } }),
    });
  });

  await page.route(/\/api\/v1\/auth\/check-phone\b.*/, async (route) => {
    const url = new URL(route.request().url());
    const phone = (url.searchParams.get('phone') || '').replace(/\D/g, '');
    const available = phone !== PHONE_TAKEN_DIGITS;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, message: 'ok', statusCode: 200, data: { available } }),
    });
  });
}

test.describe('Cadastro - Passo 1 (UI)', () => {
  test.beforeEach(async ({ page }) => {
    await mockAvailability(page);
    await page.goto('/login');
    await page.getByRole('button', { name: 'Cadastre-se' }).click();
  });

  test('exibe header e campos do Passo 1', async ({ page }) => {
    await expect(page.getByText('Passo 1 de 4')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Seus dados de contato' })).toBeVisible();
    await expect(page.getByText('Vamos começar com o básico para sua conta.')).toBeVisible();
    await expect(page.getByPlaceholder('nome@suaimobiliaria.com.br')).toBeVisible();
    await expect(page.getByPlaceholder('(00) 00000-0000')).toBeVisible();
    await expect(page.getByRole('button', { name: /Continuar/i })).toBeVisible();
  });

  // @input @validar @email_valido + @telefone_valido
  test('email e telefone válidos avançam para o Passo 2', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill(`e2e-${Date.now()}@test.com`);
    await page.getByPlaceholder('(00) 00000-0000').fill('11999998888');
    await page.getByRole('button', { name: /Continuar/i }).click();
    await expect(page.getByText('Passo 2 de 4')).toBeVisible();
  });

  // @input @validar @email_invalido
  test('email inválido mostra "E-mail inválido" ao perder foco', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill('email.exemplo.com');
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').blur();
    await expect(page.getByText('E-mail inválido')).toBeVisible();
    await expect(page.getByText('Passo 1 de 4')).toBeVisible();
  });

  // @input @validar @email_vazio
  // Spec esperava "Por favor, insira seu e-mail"; código mostra "E-mail inválido" (ver VALIDATION.md #7).
  test('email vazio mostra "E-mail inválido" ao perder foco', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').focus();
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').blur();
    await expect(page.getByText('E-mail inválido')).toBeVisible();
  });

  // @input @validar @telefone_invalido
  test('telefone curto mostra "Telefone inválido (mínimo 10 dígitos)" ao perder foco', async ({ page }) => {
    await page.getByPlaceholder('(00) 00000-0000').fill('1199');
    await page.getByPlaceholder('(00) 00000-0000').blur();
    await expect(page.getByText('Telefone inválido (mínimo 10 dígitos)')).toBeVisible();
    await expect(page.getByText('Passo 1 de 4')).toBeVisible();
  });

  // @input @validar @telefone_vazio
  // Spec esperava "Por favor, insira seu telefone"; código mostra "Telefone inválido (mínimo 10 dígitos)" (ver VALIDATION.md #7).
  test('telefone vazio mostra "Telefone inválido (mínimo 10 dígitos)" ao perder foco', async ({ page }) => {
    await page.getByPlaceholder('(00) 00000-0000').focus();
    await page.getByPlaceholder('(00) 00000-0000').blur();
    await expect(page.getByText('Telefone inválido (mínimo 10 dígitos)')).toBeVisible();
  });

  // @input @mask @telefone-masked
  test('telefone aplica máscara (XX) XXXXX-XXXX', async ({ page }) => {
    const phone = page.getByPlaceholder('(00) 00000-0000');
    await phone.fill('11999998888');
    await expect(phone).toHaveValue('(11) 99999-8888');
  });

  // @input @mask @email-masked
  // Email não tem máscara real (input type="email" puro). Verificamos que o valor é preservado sem transformação.
  test('email não é transformado por máscara', async ({ page }) => {
    const email = page.getByPlaceholder('nome@suaimobiliaria.com.br');
    await email.fill('user@example.com');
    await expect(email).toHaveValue('user@example.com');
  });

  // @input @validar @email_ja_existente
  test('email já existente mostra "E-mail já está sendo utilizado"', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill(EMAIL_TAKEN);
    await page.getByPlaceholder('(00) 00000-0000').fill('11999998888');
    await expect(page.getByText('E-mail já está sendo utilizado')).toBeVisible();
  });

  // @input @validar @telefone_ja_existente
  test('telefone já existente mostra "Telefone já está sendo utilizado"', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill(`livre-${Date.now()}@example.com`);
    await page.getByPlaceholder('(00) 00000-0000').fill(PHONE_TAKEN_DIGITS);
    await expect(page.getByText('Telefone já está sendo utilizado')).toBeVisible();
  });

  // @habilitar-botao @continuar
  test('botão Continuar fica habilitado quando ambos os campos são válidos e disponíveis', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill(`disponivel-${Date.now()}@example.com`);
    await page.getByPlaceholder('(00) 00000-0000').fill('11999998888');
    const button = page.getByRole('button', { name: /Continuar/i });
    await expect(button).toBeEnabled();
  });

  // @desabilitar-botao @continuar
  test('botão Continuar fica desabilitado quando algum campo é inválido', async ({ page }) => {
    const button = page.getByRole('button', { name: /Continuar/i });

    // Estado inicial: tudo vazio → desabilitado
    await expect(button).toBeDisabled();

    // Telefone curto → ainda desabilitado mesmo com email válido
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill('ok@example.com');
    await page.getByPlaceholder('(00) 00000-0000').fill('11');
    await expect(button).toBeDisabled();
  });

  // @desabilitar-botao + @email_ja_existente
  test('botão Continuar fica desabilitado quando email já existente', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill(EMAIL_TAKEN);
    await page.getByPlaceholder('(00) 00000-0000').fill('11999998888');
    await expect(page.getByText('E-mail já está sendo utilizado')).toBeVisible();
    await expect(page.getByRole('button', { name: /Continuar/i })).toBeDisabled();
  });

  // @desabilitar-botao + @telefone_ja_existente
  test('botão Continuar fica desabilitado quando telefone já existente', async ({ page }) => {
    await page.getByPlaceholder('nome@suaimobiliaria.com.br').fill(`livre-${Date.now()}@example.com`);
    await page.getByPlaceholder('(00) 00000-0000').fill(PHONE_TAKEN_DIGITS);
    await expect(page.getByText('Telefone já está sendo utilizado')).toBeVisible();
    await expect(page.getByRole('button', { name: /Continuar/i })).toBeDisabled();
  });
});
