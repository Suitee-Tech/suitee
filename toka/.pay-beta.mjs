// Sandbox payment driver for beta validation (dev mode).
import { chromium } from "@playwright/test";
const url = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(5000);
const fillFictitious = async () => {
  const button = page.getByRole("button", { name: /Preencher com dados fictícios/i });
  if (await button.count()) { await button.first().click(); await page.waitForTimeout(900); }
};
for (const step of [1, 2]) {
  await fillFictitious();
  await page.getByRole("button", { name: /^Continuar$/i }).first().click();
  await page.waitForTimeout(4000);
}
await fillFictitious();
const own = page.getByText(/Sou o titular do cartão/i).first();
if (await own.count()) { try { await own.click(); } catch {} await page.waitForTimeout(500); }
await page.locator('input[name="card.cardNumber"]').fill("4242 4242 4242 4242");
await page.locator('input[name="card.name"]').fill("Bruno Cariri");
await page.locator('input[name="card.expiry"]').fill("12/30");
await page.locator('input[name="card.cvv"]').fill("123");
if (!(await page.locator('input[name="card.holderTaxId"]').inputValue())) {
  await page.locator('input[name="card.holderTaxId"]').fill("111.444.777-35");
}
await page.getByRole("button", { name: /Simular Pagamento/i }).first().click();
console.log("PAY_SUBMITTED");
try { await page.waitForURL(/suitee\.com\.br/, { timeout: 120000 }); } catch {}
await page.waitForTimeout(4000);
console.log("FINAL_URL=" + page.url());
await browser.close();
