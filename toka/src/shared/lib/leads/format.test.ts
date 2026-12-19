import { describe, expect, it } from "vitest";
import { formatLeadEmail, formatLeadInterest, formatLeadValue, isInternalPlaceholderEmail } from "./format";
import { buildWhatsAppHref, leadSourceLabel } from "./labels";

describe("formatLeadValue", () => {
  it("returns em dash when budget is missing or zero", () => {
    expect(formatLeadValue(undefined, "captacao")).toBe("—");
    expect(formatLeadValue(0, "compra_venda")).toBe("—");
    expect(formatLeadValue(-100, "locacao")).toBe("—");
  });

  it("appends /mês for rental leads", () => {
    expect(formatLeadValue(6500, "locacao")).toMatch(/R\$\s*6\.500\/mês/);
    expect(formatLeadValue(1200000, "compra_venda")).toMatch(/^R\$\s*1\.200\.000$/);
  });
});

describe("formatLeadInterest", () => {
  it("preserves explicit property descriptions", () => {
    expect(formatLeadInterest("Casa Jardins", "compra_venda", 1500000)).toEqual({
      text: "Casa Jardins",
      isPlaceholder: false,
    });
  });

  it("replaces generic Interesse Geral placeholder with context from type and budget", () => {
    expect(formatLeadInterest("Interesse Geral", "captacao", 0)).toEqual({
      text: "Captação sem imóvel vinculado",
      isPlaceholder: true,
    });
    const rent = formatLeadInterest("Interesse Geral", "locacao", 5000);
    expect(rent.isPlaceholder).toBe(true);
    expect(rent.text).toMatch(/^Busca locação • R\$\s*5\.000\/mês$/);
  });
});

describe("leadSourceLabel & buildWhatsAppHref", () => {
  it("normalizes English and Portuguese API lead sources to pt-BR", () => {
    expect(leadSourceLabel("WEBSITE")).toBe("Site");
    expect(leadSourceLabel("REFERRAL")).toBe("Indicação");
    expect(leadSourceLabel("SOCIAL")).toBe("Redes Sociais");
    expect(leadSourceLabel(undefined)).toBe("Manual");
  });

  it("formats Brazilian phone numbers to wa.me links and rejects invalid phones", () => {
    expect(buildWhatsAppHref("(11) 99999-8888")).toBe("https://wa.me/5511999998888");
    expect(buildWhatsAppHref("+55 11 99999-8888")).toBe("https://wa.me/5511999998888");
    expect(buildWhatsAppHref("123")).toBeNull();
  });
});

describe("isInternalPlaceholderEmail & formatLeadEmail", () => {
  it("detects and hides @noreply.toca.internal placeholder emails", () => {
    expect(isInternalPlaceholderEmail("whatsapp++5511900000001@noreply.toca.internal")).toBe(true);
    expect(isInternalPlaceholderEmail("cliente@example.com")).toBe(false);
    expect(formatLeadEmail("whatsapp++5511900000001@noreply.toca.internal")).toBe("Não informado (WhatsApp)");
    expect(formatLeadEmail("cliente@example.com")).toBe("cliente@example.com");
    expect(formatLeadEmail("")).toBe("—");
  });
});
