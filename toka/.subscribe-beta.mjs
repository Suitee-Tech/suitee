// Full UI journey: subscribe from the page, pay on the hosted checkout, return.
import { openSubscriptionPage } from "./.screen-beta.mjs";

const { browser, page } = await openSubscriptionPage("/assinatura");
const cta = page.getByLabel("Plano Starter").getByRole("button", { name: "Começar 15 dias grátis" });
console.log("CTA_ENABLED=" + (await cta.isEnabled()));
await cta.click();
await page.waitForURL(/app\.abacatepay\.com/, { timeout: 60000 });
console.log("CHECKOUT_URL=" + page.url());

await page.waitForTimeout(5000);
const fillFictitious = async () => {
  const button = page.getByRole("button", { name: /Preencher com dados fictícios/i });
  if (await button.count()) { await button.first().click(); await page.waitForTimeout(900); }
};
await page.screenshot({ path: "/tmp/checkout-step1.png", fullPage: true });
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
await page.screenshot({ path: "/tmp/checkout-card.png", fullPage: true });
await page.getByRole("button", { name: /Simular Pagamento/i }).first().click();
console.log("PAY_SUBMITTED");
try { await page.waitForURL(/app-beta\.suitee\.com\.br/, { timeout: 120000 }); } catch {}
await page.waitForTimeout(12000);
await page.screenshot({ path: "/tmp/ah-ha-final.png", fullPage: true });
console.log("FINAL_URL=" + page.url());
const text = await page.evaluate(() => document.body.innerText);
const at = text.indexOf("Assinatura e Consumo");
console.log("PAGE=" + JSON.stringify(text.slice(at, at + 900)));
await browser.close();
