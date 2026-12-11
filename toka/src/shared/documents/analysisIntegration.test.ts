import { describe, expect, it } from "vitest";
import type { DocumentDTO } from "../services/document.service";
import {
  documentMatchesCriterion,
  extractCriterionSuggestionFromDocument,
  findDocumentForChecklistItem,
  getDocumentAnalysisLinks,
  inferCriterionStatusFromValue,
  isChecklistLinkedDocument,
  isScopedAnalysisEvidenceForParties,
  parseCurrencyIntBRL,
  suggestCriteriaForChecklistItem,
} from "./analysisIntegration";

function makeDoc(overrides: Partial<DocumentDTO> = {}): DocumentDTO {
  return {
    id: "doc-1",
    tenant_id: "tenant-1",
    name: "Comprovante de Renda — holerite.pdf",
    file_type: "application/pdf",
    file_size: 1200,
    category: "comprovante",
    status: "pendente",
    entity_id: "deal-1",
    entity_type: "deal",
    source: "portal",
    uploaded_by: "amaranta@gmail.com",
    upload_date: "2026-12-10T10:00:00Z",
    signers: [],
    version: 1,
    created_at: "2026-12-10T10:00:00Z",
    updated_at: "2026-12-10T10:00:00Z",
    ...overrides,
  };
}

describe("analysisIntegration", () => {
  it("normalizes legacy analysis_party_id and multi-link analysis_links without duplicates", () => {
    const doc = makeDoc({
      analysis_party_id: "party-1",
      analysis_criterion: "income",
      analysis_links: [
        { party_id: "party-1", criterion: "income" },
        { party_id: "party-1", criterion: "legal_opinion" },
      ],
    });
    expect(getDocumentAnalysisLinks(doc)).toHaveLength(2);
    expect(documentMatchesCriterion(doc, "party-1", "income")).toBe(true);
    expect(documentMatchesCriterion(doc, "party-1", "legal_opinion")).toBe(true);
    expect(documentMatchesCriterion(doc, "party-2", "income")).toBe(false);
    expect(isScopedAnalysisEvidenceForParties(doc, new Set(["party-1"]))).toBe(true);
    expect(isScopedAnalysisEvidenceForParties(doc, new Set(["party-2"]))).toBe(false);
    expect(isChecklistLinkedDocument(doc)).toBe(true);
    expect(isChecklistLinkedDocument(makeDoc({ entity_type: "analysis" }))).toBe(false);
  });

  it("maps checklist items to matching analysis criteria while excluding civil status certs from CND", () => {
    expect(
      suggestCriteriaForChecklistItem({ name: "Comprovante de Renda ou Declaração de IR", category: "financeiro" }),
    ).toEqual(["income"]);
    expect(
      suggestCriteriaForChecklistItem({ name: "Certidões Negativas (Federal, Estadual, Municipal)", category: "juridico" }),
    ).toEqual(["cnd"]);
    expect(
      suggestCriteriaForChecklistItem({ name: "Certidão de Nascimento ou Casamento", category: "pessoal" }),
    ).toEqual([]);
    expect(
      suggestCriteriaForChecklistItem({ name: "Contrato Social e Alterações", category: "juridico" }, ["cnd", "legal_opinion"]),
    ).toEqual(["legal_opinion"]);
    expect(
      suggestCriteriaForChecklistItem({ name: "Consulta Serasa / Score", category: "financeiro" }),
    ).toEqual(["score"]);
    expect(
      suggestCriteriaForChecklistItem({ name: "Balanço Patrimonial (último exercício)", category: "financeiro" }, ["cnd", "legal_opinion"]),
    ).toEqual([]);
  });

  it("parses Brazilian and decimal currency formats into whole BRL", () => {
    expect(parseCurrencyIntBRL("R$ 4.165,00")).toBe(4165);
    expect(parseCurrencyIntBRL("4165.80")).toBe(4166);
    expect(parseCurrencyIntBRL("12.500")).toBe(12500);
    expect(parseCurrencyIntBRL("")).toBeUndefined();
  });

  it("extracts income/score/cnd suggestions from OCR extraction fields and matches checklist documents", () => {
    const doc = makeDoc({
      id: "doc-renda",
      checklist_item_id: "item-renda",
      extraction: {
        status: "completed",
        overall_confidence: 0.92,
        extracted_at: "2026-12-10T10:01:00Z",
        fields: [
          {
            name: "monthly_income",
            label: "Renda mensal (R$)",
            target: "party.due_diligence.monthly_income",
            value: "4165",
            confidence: 0.91,
            tier: "high",
            source: "ocr",
            validation_status: "valid",
          },
        ],
      },
    });
    expect(findDocumentForChecklistItem([doc], { id: "item-renda" })?.id).toBe("doc-renda");
    const suggestion = extractCriterionSuggestionFromDocument(doc, "income");
    expect(suggestion).toMatchObject({
      criterion: "income",
      numericValue: 4165,
      rawValue: "4165",
    });
    expect(suggestion?.displayValue).toContain("4.165");
  });

  it("infers criterion review status for Parecer presets and Brazilian CND negative-certificate semantics", () => {
    expect(inferCriterionStatusFromValue("legal_opinion", "Aprovado sem ressalvas")).toBe("approved");
    expect(inferCriterionStatusFromValue("legal_opinion", "Aprovado com ressalvas")).toBe("approved");
    expect(inferCriterionStatusFromValue("legal_opinion", "Documentação complementar solicitada")).toBe("in_review");
    expect(inferCriterionStatusFromValue("legal_opinion", "Reprovado")).toBe("rejected");
    expect(inferCriterionStatusFromValue("legal_opinion", "Desaprovado")).toBe("rejected");
    expect(inferCriterionStatusFromValue("legal_opinion", "Parecer desfavorável")).toBe("rejected");
    expect(inferCriterionStatusFromValue("legal_opinion", "")).toBeNull();

    // CND Negativa e Positiva com efeito de negativa significam ausência de débitos impeditivos -> approved
    expect(inferCriterionStatusFromValue("cnd", "Negativa (Sem pendências)")).toBe("approved");
    expect(inferCriterionStatusFromValue("cnd", "Positiva com efeito de negativa")).toBe("approved");
    expect(inferCriterionStatusFromValue("cnd", "Negativa")).toBe("approved");
    expect(inferCriterionStatusFromValue("cnd", "OK")).toBe("approved");
    // CND Positiva (Com pendências) / Em emissão não devem aprovar automaticamente
    expect(inferCriterionStatusFromValue("cnd", "Positiva (Com pendências)")).toBe("in_review");
    expect(inferCriterionStatusFromValue("cnd", "Em emissão")).toBe("in_review");
    expect(inferCriterionStatusFromValue("cnd", "Positiva")).toBe("in_review");
    expect(inferCriterionStatusFromValue("cnd", "Irregular")).toBe("rejected");

    expect(inferCriterionStatusFromValue("score", "890")).toBeNull();
    expect(inferCriterionStatusFromValue("income", 4500)).toBeNull();
  });
});
