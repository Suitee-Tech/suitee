import { describe, expect, it } from "vitest";
import type { DocumentChecklistItem } from "../../../../../shared/data";
import {
  CHECKLIST_STATUS_META,
  checklistStatusDot,
  computeChecklistSummaryMetrics,
  computeMissingGuaranteeDocs,
  isGuaranteeConflictItem,
} from "./documentationUtils";

const baseItem = (overrides: Partial<DocumentChecklistItem>): DocumentChecklistItem => ({
  id: "i1",
  name: "CPF",
  category: "pessoal",
  status: "pending",
  required: true,
  ...overrides,
});

describe("documentationUtils status & metrics", () => {
  it("keeps bar metrics strictly scoped to required items without mixing optional solicited items", () => {
    const items: DocumentChecklistItem[] = [
      baseItem({ id: "1", name: "Residência", status: "uploaded", required: true }),
      baseItem({ id: "2", name: "Renda", status: "pending", solicited: true, required: true }),
      baseItem({ id: "3", name: "CPF", status: "pending", solicited: true, required: true }),
      baseItem({ id: "4", name: "Fiador", status: "pending", solicited: true, required: false }),
      baseItem({ id: "5", name: "Telefone", status: "pending", solicited: true, required: false }),
    ];

    const m = computeChecklistSummaryMetrics(items);
    expect(m.total).toBe(5);
    expect(m.solicited).toBe(4);
    expect(m.usesRequiredScope).toBe(true);
    expect(m.barTotal).toBe(3);
    expect(m.barApproved).toBe(0);
    expect(m.barAnalysis).toBe(1);
    expect(m.barSolicited).toBe(2);
    expect(m.barPending).toBe(0);
    expect(m.barRejected).toBe(0);
    expect(m.remaining).toBe(3);
    expect(m.complete).toBe(false);
  });

  it("uses distinct color tokens for Em análise and Solicitado", () => {
    const analysis = baseItem({ status: "uploaded" });
    const solicited = baseItem({ status: "pending", solicited: true });
    expect(checklistStatusDot(analysis)).toBe(CHECKLIST_STATUS_META.analysis.dot);
    expect(checklistStatusDot(solicited)).toBe(CHECKLIST_STATUS_META.solicited.dot);
    expect(checklistStatusDot(analysis)).not.toBe(checklistStatusDot(solicited));
  });

  it("computes only missing guarantee docs case-insensitively", () => {
    const suggested = [{ name: "Comprovante da Caução" }, { name: "Recibo de Depósito" }];
    const checklist = [baseItem({ name: "  comprovante da caução " })];
    expect(computeMissingGuaranteeDocs(suggested, checklist)).toEqual([{ name: "Recibo de Depósito" }]);
  });

  it("flags fiador docs under non-fiador guarantees without false positives", () => {
    const fiadorDoc = baseItem({ name: "Documentos do Fiador", description: "Caso a garantia seja fiança", status: "pending" });
    const seguroDoc = baseItem({ name: "Apólice de seguro-fiança", status: "pending" });
    const approvedFiador = baseItem({ name: "Documentos do Fiador", status: "approved" });

    expect(isGuaranteeConflictItem(fiadorDoc, "CAUCAO")).toBe(true);
    expect(isGuaranteeConflictItem(fiadorDoc, "FIADOR")).toBe(false);
    expect(isGuaranteeConflictItem(approvedFiador, "CAUCAO")).toBe(false);
    expect(isGuaranteeConflictItem(seguroDoc, "SEGURO_FIANCA")).toBe(false);
  });
});
