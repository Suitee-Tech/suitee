import { describe, expect, it } from "vitest";
import { buildRoleLegacy, toPartyLoopItem } from "../utils/contractParties";
import {
  formatContractCep,
  formatContractCurrency,
  formatContractDocument,
  formatContractDocumentsList,
  formatContractPhone,
  formatContractVariableValue,
  getContractVariableMaskKind,
} from "./contractFormatting";

describe("contractFormatting", () => {
  describe("formatContractDocument", () => {
    it("formata CPF de 11 dígitos e CNPJ de 14 dígitos", () => {
      expect(formatContractDocument("68420573108")).toBe("684.205.731-08");
      expect(formatContractDocument("12345678000190")).toBe("12.345.678/0001-90");
    });

    it("normaliza pontuações parciais ou espaços quando possui 11 ou 14 dígitos", () => {
      expect(formatContractDocument(" 684.20573108 ")).toBe("684.205.731-08");
    });

    it("preserva placeholders, vazios e valores que não sejam CPF/CNPJ", () => {
      expect(formatContractDocument("", "N/A")).toBe("N/A");
      expect(formatContractDocument("______________________")).toBe("______________________");
      expect(formatContractDocument("123")).toBe("123");
      expect(formatContractDocument("AB123456")).toBe("AB123456");
    });
  });

  describe("formatContractDocumentsList", () => {
    it("formata cada documento em listas separadas por ponto e vírgula", () => {
      expect(formatContractDocumentsList("68420573108; 12345678000190")).toBe(
        "684.205.731-08; 12.345.678/0001-90",
      );
      expect(formatContractDocumentsList("111; 222")).toBe("111; 222");
    });
  });

  describe("formatContractPhone", () => {
    it("formata celulares (11) e fixos (10) brasileiros incluindo +55", () => {
      expect(formatContractPhone("11928384433")).toBe("(11) 92838-4433");
      expect(formatContractPhone("1132324455")).toBe("(11) 3232-4455");
      expect(formatContractPhone("+5511928384433")).toBe("(11) 92838-4433");
      expect(formatContractPhone("55 11 3232 4455")).toBe("(11) 3232-4455");
    });

    it("preserva telefones internacionais não-BR, placeholders e stubs curtos", () => {
      expect(formatContractPhone("+14155552671")).toBe("+14155552671");
      expect(formatContractPhone("119999999")).toBe("119999999");
      expect(formatContractPhone("1")).toBe("1");
      expect(formatContractPhone("______________________")).toBe("______________________");
    });
  });

  describe("formatContractCep", () => {
    it("formata CEPs de 8 dígitos e preserva parciais/placeholders", () => {
      expect(formatContractCep("01310100")).toBe("01310-100");
      expect(formatContractCep("01000")).toBe("01000");
      expect(formatContractCep("______________________")).toBe("______________________");
    });
  });

  describe("formatContractCurrency", () => {
    it("formata números e strings numéricas em BRL", () => {
      const normalize = (v: string) => v.replace(/\u00a0/g, " ");
      expect(normalize(formatContractCurrency("8500"))).toBe("R$ 8.500,00");
      expect(normalize(formatContractCurrency("8500.5"))).toBe("R$ 8.500,50");
      expect(normalize(formatContractCurrency("1.500.000,75"))).toBe("R$ 1.500.000,75");
      expect(normalize(formatContractCurrency("1.500"))).toBe("R$ 1.500,00");
      expect(normalize(formatContractCurrency(250000))).toBe("R$ 250.000,00");
    });

    it("preserva textos livres e percentuais", () => {
      expect(formatContractCurrency("A combinar")).toBe("A combinar");
      expect(formatContractCurrency("2%")).toBe("2%");
    });
  });

  describe("getContractVariableMaskKind & formatContractVariableValue", () => {
    it("mapeia variáveis padrão e customizadas corretamente e exclui RG/extenso/percentual", () => {
      expect(getContractVariableMaskKind("buyer_document")).toBe("document");
      expect(getContractVariableMaskKind("company_document")).toBe("document");
      expect(getContractVariableMaskKind("buyers.0.spouse_document")).toBe("document");
      expect(getContractVariableMaskKind("testemunha_cpf")).toBe("document");
      expect(getContractVariableMaskKind("buyers_documents_list")).toBe("documents_list");
      expect(getContractVariableMaskKind("buyers_phones_list")).toBe("phones_list");
      expect(getContractVariableMaskKind("tenant_2_phone")).toBe("phone");
      expect(getContractVariableMaskKind("corretor_whatsapp")).toBe("phone");
      expect(getContractVariableMaskKind("property_zip")).toBe("cep");
      expect(getContractVariableMaskKind("property_postal_code")).toBe("cep");
      expect(getContractVariableMaskKind("buyer_address_postal_code")).toBe("cep");
      expect(getContractVariableMaskKind("deal_value")).toBe("currency");
      expect(getContractVariableMaskKind("rent_monthly_amount")).toBe("currency");

      expect(getContractVariableMaskKind("buyer_identity_document")).toBeNull();
      expect(getContractVariableMaskKind("deal_value_written")).toBeNull();
      expect(getContractVariableMaskKind("contract_late_fee_pct")).toBeNull();
      expect(getContractVariableMaskKind("amount")).toBeNull();
    });

    it("aplica a máscara correta via formatContractVariableValue", () => {
      expect(formatContractVariableValue("seller_document", "12345678000190")).toBe(
        "12.345.678/0001-90",
      );
      expect(formatContractVariableValue("buyer_phone", "11999887766")).toBe(
        "(11) 99988-7766",
      );
      expect(formatContractVariableValue("buyers_phones_list", "11999887766; 1132324455")).toBe(
        "(11) 99988-7766; (11) 3232-4455",
      );
      expect(formatContractVariableValue("property_zip", "01310100")).toBe(
        "01310-100",
      );
      expect(formatContractVariableValue("buyer_identity_document", "123456789")).toBe(
        "123456789",
      );
      expect(
        formatContractVariableValue("contract_security_deposit", "12000").replace(/\u00a0/g, " "),
      ).toBe("R$ 12.000,00");
    });
  });

  describe("contractParties integration", () => {
    it("aplica máscaras em toPartyLoopItem e buildRoleLegacy preservando placeholders e stubs", () => {
      const party = toPartyLoopItem({
        name: "Ana",
        document: "68420573108",
        phone: "+5511928384433",
        qualification: {
          identity_document: "548923179",
          address_street: "Rua Teste",
          address_number: "10",
          address_postal_code: "01310100",
          spouse_document: "98765432100",
          representative_document: "12345678000190",
        },
      });

      expect(party.document).toBe("684.205.731-08");
      expect(party.phone).toBe("(11) 92838-4433");
      expect(party.identity_document).toBe("548923179");
      expect(party.address_postal_code).toBe("01310-100");
      expect(party.address).toContain("CEP 01310-100");
      expect(party.spouse_document).toBe("987.654.321-00");
      expect(party.representative_document).toBe("12.345.678/0001-90");

      const legacy = buildRoleLegacy(
        "tenant",
        "tenants",
        [
          { name: "Ana", document: "68420573108", phone: "11928384433" },
          { name: "Empresa", document: "12345678000190", phone: "1132324455" },
        ],
        { name: "Ana", document: "68420573108", phone: "11928384433" },
      );

      expect(legacy.tenants_documents_list).toBe("684.205.731-08; 12.345.678/0001-90");
      expect(legacy.tenants_phones_list).toBe("(11) 92838-4433; (11) 3232-4455");
      expect(legacy.tenant_document).toBe("684.205.731-08");
      expect(legacy.tenant_phone).toBe("(11) 92838-4433");
      expect(legacy.tenant_2_document).toBe("12.345.678/0001-90");
      expect(legacy.tenant_2_phone).toBe("(11) 3232-4455");

      const emptyOrStub = toPartyLoopItem({ document: "111", phone: "" });
      expect(emptyOrStub.document).toBe("111");
      expect(emptyOrStub.phone).toBe("______________________");
    });
  });
});
