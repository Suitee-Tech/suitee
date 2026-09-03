import { defineConfig, devices } from '@playwright/test';

// Configuração dedicada aos cenários Cariri. Executa contra a stack completa
// que já está rodando localmente (make up ENV=local SUPABASE_LOCAL=0).
//
// - Frontend (nginx+Docker): http://localhost:3000
// - Gateway (API real):       http://localhost:8080/api/v1
//
// Não sobe nenhum webServer: a stack e o Supabase local já estão no ar.

export default defineConfig({
  testDir: './e2e-cariri',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-cariri-report', open: 'never' }],
  ],
  outputDir: 'test-results/cariri',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
