// Screens the beta subscription page with an authenticated admin session.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const session = JSON.parse(readFileSync("/tmp/beta_session.json", "utf8"));
// The app keeps the access token in memory and the refresh token in an HttpOnly
// cookie served from the API host, so both hosts receive the cookie.
const cookie = (domain) => ({
  name: "refresh_token", value: session.refresh_token, domain,
  path: "/api/v1/auth", httpOnly: true, secure: true, sameSite: "None",
});

export async function openSubscriptionPage(path = "/assinatura", size = { width: 1440, height: 2400 }) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: size });
  await context.addCookies([cookie("api-beta.suitee.com.br"), cookie("app-beta.suitee.com.br")]);
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("auth_has_session", "1");
    window.localStorage.setItem("current_company_id", "bc46e19a-7750-4ed8-a5fb-ebe48ee99a91");
  });
  await page.goto("https://app-beta.suitee.com.br" + path, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(9000);
  return { browser, page };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2] || "/tmp/assinatura.png";
  const path = process.argv[3] || "/assinatura";
  const { browser, page } = await openSubscriptionPage(path);
  await page.screenshot({ path: out, fullPage: true });
  console.log("URL=" + page.url());
  console.log("TEXT=" + JSON.stringify((await page.evaluate(() => document.body.innerText)).slice(0, 1600)));
  await browser.close();
}
