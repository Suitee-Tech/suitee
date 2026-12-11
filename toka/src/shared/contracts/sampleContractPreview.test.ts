import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import { buildSampleContractVariableData, simulateTemplatePreview } from "./sampleContractPreview";

function makeMinimalDocxBase64(bodyText: string): string {
  const zip = new PizZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>${bodyText}</w:t></w:r></w:p>
  </w:body>
</w:document>`,
  );
  return zip.generate({ type: "base64" });
}

describe("sampleContractPreview", () => {
  it("builds semantic Portuguese sample data for SALE and RENT scenarios", () => {
    const sale = buildSampleContractVariableData("SALE");
    expect(sale.deal_type).toBe("Venda");
    expect(sale.buyer_name).toBe("Lucas Ferreira Mendes");
    expect(sale.seller_name).toBe("Helena Duarte Nogueira");
    expect(sale.company_creci).toBe("CRECI-SP 042180-J");
    expect(sale.property_notary_office).toBe("4º Oficial de Registro de Imóveis de São Paulo/SP");
    expect(sale.property_deed_status).toBe("Regular");
    expect(sale.broker_primary_registration).toBe("CRECI-SP 189432-F");
    expect(sale.broker_primary_phone).toBe("(11) 99812-3456");
    expect(sale.broker_listing_registration).toBe("CRECI-SP 189432-F");
    expect(sale.broker_listing_phone).toBe("(11) 99812-3456");
    expect(sale.broker_listing_pct).toBe("100");
    expect(String(sale.sale_dacao_amount).replace(/\u00a0/g, " ")).toBe("R$ 150.000,00");
    expect(String(sale.due_diligence_monthly_income).replace(/\u00a0/g, " ")).toBe("R$ 45.000,00");
    expect(sale.contract_admin_fee_pct).toBe("8");

    const rent = buildSampleContractVariableData("RENT");
    expect(rent.deal_type).toBe("Locação");
    expect(rent.tenant_name).toBe("Rafael Costa Alencar");
    expect(rent.landlord_name).toBe("Helena Duarte Nogueira");
    expect(rent.company_creci).toBe("CRECI-SP 042180-J");
    expect(String(rent.due_diligence_monthly_income).replace(/\u00a0/g, " ")).toBe("R$ 28.000,00");
    expect(String(rent.rent_bundled_items_total).replace(/\u00a0/g, " ")).toBe("R$ 2.270,00");
    expect(String(rent.rent_bundled_items_summary).replace(/\u00a0/g, " ")).toContain("Condomínio (R$ 1.850,00)");
    expect(String(rent.utility_accounts_summary).replace(/\u00a0/g, " ")).toContain("Energia elétrica (Enel SP)");
    expect(rent.inspection_entry_inspector).toBe("Carlos Eduardo Viana");
    expect(rent.property_keys_count).toBe("2");
    expect(rent.property_keys_codes).toBe("CH-420A; CH-420B");
  });

  it("fills template DOCX variables and reports unrecognized custom keys", () => {
    const templateBase64 = makeMinimalDocxBase64(
      "Contrato de {{deal_type}} entre {{buyer_name}} e cláusula {{clausula_especial}}.",
    );

    const simulated = simulateTemplatePreview(templateBase64, "SALE");
    expect(simulated.variableCount).toBe(3);
    expect(simulated.customKeys).toEqual(["clausula_especial"]);
    expect(simulated.filledBase64.startsWith("data:")).toBe(true);

    const outZip = new PizZip(simulated.filledBase64.split(",")[1], { base64: true });
    const xml = outZip.file("word/document.xml")?.asText() || "";
    expect(xml).toContain("Contrato de Venda entre Lucas Ferreira Mendes");
    expect(xml).toContain("[exemplo: clausula_especial]");
  });
});
