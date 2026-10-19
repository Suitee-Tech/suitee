const { chromium } = require('/Users/macbookair/toca/toka/node_modules/@playwright/test');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1240, height: 1100 }, deviceScaleFactor: 2 });
  await page.goto('file://' + path.resolve('prototipo.html'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  await page.screenshot({ path: 'assets/prototipo-principal.png', fullPage: true });
  console.log('principal ok');

  await page.getByRole('button', { name: 'Configurar pacotes' }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'assets/prototipo-gaveta.png' });
  console.log('gaveta ok');

  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  const item = page.locator('.item', { hasText: 'RG ou CNH' }).first();
  await item.locator('button[onclick^="openItemMenu"]').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'assets/prototipo-menu.png' });
  console.log('menu ok');

  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  await page.getByRole('button', { name: /Solicitar 4 documentos/ }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'assets/prototipo-solicitar.png' });
  console.log('solicitar ok');

  await browser.close();
})().catch(err => { console.error(err); process.exit(1); });
