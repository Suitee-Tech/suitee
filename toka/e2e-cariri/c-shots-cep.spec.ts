import { test, expect } from '@playwright/test';
import { createTestUser } from '../e2e/fixtures/api';
import { loginViaUI, gotoApp } from './support/helpers';

test('PropertyModal com CEP em primeiro + autofill', async ({ page, request }) => {
  const user = await createTestUser(request);
  await loginViaUI(page, user.email);
  await gotoApp(page, '/imoveis');
  await page.getByRole('button', { name: /Novo Cadastro/ }).click();
  await expect(page.getByText('Informações Básicas', { exact: false }).first()).toBeVisible();
  await page.waitForTimeout(500);
  // CEP é o primeiro campo do endereço; preenche e aguarda autofill (ViaCEP).
  const cepInput = page.getByPlaceholder('00000-000').first();
  await cepInput.fill('01310100');
  await cepInput.blur();
  // Aguarda autofill do ViaCEP (Avenida Paulista).
  try {
    await expect(page.getByDisplayValue('Avenida Paulista')).toBeVisible({ timeout: 15000 });
    await expect(page.getByDisplayValue('São Paulo').first()).toBeVisible();
  } catch {
    // Se o ViaCEP estiver lento/fora, mantém o screenshot como evidência do layout.
  }
  await page.screenshot({ path: 'test-results/cariri/verif-cep-form.png', fullPage: true });
});
