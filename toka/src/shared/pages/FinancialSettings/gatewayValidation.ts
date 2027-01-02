import type { GatewayEnvironment } from "../../services/paymentGateway.service";

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_SIMPLE_RE = /^[0-9a-fA-F:]+$/;

export function isValidIPOrCIDR(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  const parts = value.split("/");
  if (parts.length > 2) return false;
  const ip = parts[0];
  const isV4 = IPV4_RE.test(ip);
  const isV6 = ip.includes(":") && IPV6_SIMPLE_RE.test(ip) && !ip.includes(":::");
  if (!isV4 && !isV6) return false;
  if (parts.length === 2) {
    if (!/^\d{1,3}$/.test(parts[1])) return false;
    const prefix = Number(parts[1]);
    if (isV4 && (prefix < 0 || prefix > 32)) return false;
    if (isV6 && (prefix < 0 || prefix > 128)) return false;
  }
  return true;
}

export function findInvalidIPs(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !isValidIPOrCIDR(s));
}

export function isValidOptionalUrl(raw: string, requireHttps: boolean): boolean {
  const value = raw.trim();
  if (!value) return true;
  try {
    const parsed = new URL(value);
    if (!parsed.host || parsed.username || parsed.password) return false;
    if (requireHttps) return parsed.protocol === "https:";
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function checkApiKeyEnvMismatch(
  provider: string,
  env: GatewayEnvironment,
  apiKey: string,
): string | null {
  const key = apiKey.trim();
  if (!key) return null;
  if (provider === "stripe" || provider === "pagarme") {
    if (env === "sandbox" && key.startsWith("sk_live_")) {
      return "Chave sk_live_ não é permitida em Sandbox.";
    }
    if (env === "production" && key.startsWith("sk_test_")) {
      return "Chave sk_test_ não é permitida em Produção.";
    }
  }
  if (provider === "mercadopago" && env === "production" && key.startsWith("TEST-")) {
    return "Chave TEST- não é permitida em Produção.";
  }
  if (provider === "asaas") {
    if (env === "sandbox" && key.startsWith("$aact_prod_")) {
      return "Chave de produção Asaas ($aact_prod_) não é permitida em Sandbox.";
    }
    if (env === "production" && key.startsWith("$aact_hmlg_")) {
      return "Chave de homologação Asaas ($aact_hmlg_) não é permitida em Produção.";
    }
  }
  return null;
}

export function formatBRLCents(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}
