import { describe, expect, it, vi } from "vitest";
import { evaluateTemplateChecklist, renderTemplateAuditSurface } from "./templateAudit";

describe("templateAudit", () => {
  it("evaluates SALE and RENT checklist coverage accurately", () => {
    const saleReport = evaluateTemplateChecklist(
      ["buyer_name", "buyer_document", "deal_value", "property_registry_number"],
      "SALE",
    );
    expect(saleReport.totalCount).toBe(8);
    expect(saleReport.items.find((i) => i.id === "buyer")?.covered).toBe(true);
    expect(saleReport.items.find((i) => i.id === "seller")?.covered).toBe(false);
    expect(saleReport.items.find((i) => i.id === "registry")?.covered).toBe(true);
    expect(saleReport.items.find((i) => i.id === "registry")?.suggestedKey).toBe("property_registration");

    const canonicalSale = evaluateTemplateChecklist(
      ["property_notary_office", "deal_value_written", "down_payment", "financed_value"],
      "SALE",
    );
    expect(canonicalSale.items.find((i) => i.id === "registry")?.covered).toBe(true);
    expect(canonicalSale.items.find((i) => i.id === "price")?.covered).toBe(true);

    const rentReport = evaluateTemplateChecklist(["tenant_name", "rent_monthly_amount", "contract_term_months"], "RENT");
    expect(rentReport.items.find((i) => i.id === "tenant")?.covered).toBe(true);
    expect(rentReport.items.find((i) => i.id === "rent-amount")?.covered).toBe(true);
    expect(rentReport.items.find((i) => i.id === "lease-term")?.covered).toBe(true);
    expect(rentReport.items.find((i) => i.id === "landlord")?.covered).toBe(false);
  });

  it("renders floating audit surface, switches scenarios, triggers insert/locate, and cleans up", () => {
    const container = document.createElement("div");
    let currentKeys = ["buyer_name"];
    const listeners = new Set<() => void>();
    const onInsertVariable = vi.fn();
    const onLocateVariable = vi.fn();

    const handle = renderTemplateAuditSurface(container, {
      getFoundKeys: () => currentKeys,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onInsertVariable,
      onLocateVariable,
    });

    expect(container.textContent).toContain("1/8 itens cobertos");

    // Click Locate on covered buyer_name
    const locateBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent === "Localizar",
    );
    locateBtn?.click();
    expect(onLocateVariable).toHaveBeenCalledWith("buyer_name");

    // Click Insert on uncovered seller_name
    const insertSeller = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("{{seller_name}}"),
    );
    insertSeller?.click();
    expect(onInsertVariable).toHaveBeenCalledWith("seller_name");

    // Simulate document edit updating keys -> listener refreshes progress
    currentKeys = ["buyer_name", "seller_name", "deal_value"];
    listeners.forEach((fn) => fn());
    expect(container.textContent).toContain("3/8 itens cobertos");

    // Switch to Locação scenario (`deal_value` already satisfies Aluguel e Vencimento; tenant is missing)
    const rentTab = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent === "Locação",
    );
    rentTab?.click();
    expect(container.textContent).toContain("Inquilino / Locatário");
    expect(container.textContent).toContain("{{tenant_name}}");

    handle.destroy();
    expect(listeners.size).toBe(0);
    expect(container.children.length).toBe(0);
  });
});
