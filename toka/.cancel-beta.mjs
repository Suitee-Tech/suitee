// Drives the cancellation flow on the beta page and screenshots each step.
import { openSubscriptionPage } from "./.screen-beta.mjs";

const { browser, page } = await openSubscriptionPage("/assinatura");
const cancelButton = page.getByRole("button", { name: "Cancelar renovação" });
if (!(await cancelButton.count())) {
  console.log("NO_CANCEL_BUTTON=" + JSON.stringify((await page.evaluate(() => document.body.innerText)).slice(0, 400)));
  await browser.close();
  process.exit(1);
}
await cancelButton.click();
await page.waitForTimeout(1200);
await page.screenshot({ path: "/tmp/assinatura-cancelar.png", fullPage: true });
const dialog = page.getByRole("dialog");
console.log("DIALOG=" + JSON.stringify((await dialog.innerText()).slice(0, 1200)));
await page.getByRole("radio", { name: "Falta um recurso que eu preciso" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: /Confirmar cancelamento|Encerrar teste/ }).click();
await page.waitForTimeout(15000);
await page.screenshot({ path: "/tmp/assinatura-cancelada.png", fullPage: true });
console.log("STATUS_TEXT=" + JSON.stringify((await page.evaluate(() => document.body.innerText)).slice(600, 1300)));
await browser.close();
