import { describe, expect, it } from "vitest";
import type { DealDTO } from "../../../../../shared/services/deal.service";
import type { DocumentDTO } from "../../../../../shared/services/document.service";
import { buildAnalysisReportData, buildAnalysisReportSummaryText } from "./analysisReportModel";
import { buildAnalysisInfographicSvg } from "./analysisReportSvg";
import { exportAnalysisReportPdf } from "./analysisReportPdf";
import type { AnalysisPolicyDTO } from "../../../../../shared/documents/analysisPolicy";

const ALL_REQUIRED_POLICY: AnalysisPolicyDTO = {
  schema_version: 1,
  revision: 1,
  spouse_inherits_principal: true,
  source: "tenant_settings",
  rules: {
    RENT: {
      tenant: { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
      guarantor: { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
      owner: { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
    },
    SALE: {
      buyer: { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
      owner: { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
      guarantor: { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
    },
  },
};

function makeDealFixture(): DealDTO {
  return {
    id: "deal-report-1",
    display_id: "NEG-2048",
    tenant_id: "tenant-1",
    type: "RENT",
    status: "ANALYSIS",
    property_id: "prop-1",
    owner_id: "owner-1",
    customer_id: "cust-1",
    broker_id: "broker-1",
    value: 3000,
    commission: 0,
    created_at: "2026-10-01T10:00:00.000Z",
    updated_at: "2026-10-02T14:30:00.000Z",
    due_diligence: {
      status: "APPROVED",
      cnd_status: "OK",
      updated_at: "2026-10-02T14:30:00.000Z",
    },
    parties: [
      {
        id: "p-tenant",
        name: "Ana Paula <Silva> & Cia",
        email: "ana@example.com",
        document: "12345678901",
        role: "tenant",
        is_primary: true,
        created_at: "2026-10-01T10:00:00.000Z",
        updated_at: "2026-10-02T14:30:00.000Z",
        due_diligence: {
          status: "APPROVED",
          score_serasa: 810,
          cnd_status: "Negativa (Sem pendências)",
          legal_opinion: "Aprovado sem ressalvas",
          monthly_income: 12000,
          criteria: {
            score: { status: "approved" },
          },
          updated_at: "2026-10-02T14:30:00.000Z",
        },
      },
      {
        id: "p-guarantor",
        name: "Carlos Eduardo",
        email: "carlos@example.com",
        document: "98765432100",
        role: "guarantor",
        is_primary: false,
        created_at: "2026-10-01T10:00:00.000Z",
        updated_at: "2026-10-02T14:30:00.000Z",
        due_diligence: {
          status: "PENDING",
          score_serasa: 520,
          cnd_status: "",
          legal_opinion: "Documentação complementar solicitada",
          monthly_income: 8000,
          updated_at: "2026-10-02T14:30:00.000Z",
        },
      },
    ],
    checklist: [
      {
        id: "chk-1",
        storage_key: "",
        name: "RG ou CNH",
        category: "pessoal",
        party_id: "p-tenant",
        status: "APPROVED",
        required: true,
        solicited: true,
      },
      {
        id: "chk-2",
        storage_key: "",
        name: "Comprovante de Renda",
        category: "financeiro",
        party_id: "p-guarantor",
        status: "REJECTED",
        required: true,
        solicited: true,
      },
    ],
  };
}

function makeDoc(
  overrides: Partial<DocumentDTO> & Pick<DocumentDTO, "id" | "name" | "category" | "status">,
): DocumentDTO {
  return {
    tenant_id: "tenant-1",
    file_type: "application/pdf",
    file_size: 1024,
    source: "toca-deal",
    uploaded_by: "user-1",
    upload_date: "2026-10-02T14:30:00.000Z",
    signers: [],
    version: 1,
    created_at: "2026-10-02T14:30:00.000Z",
    updated_at: "2026-10-02T14:30:00.000Z",
    ...overrides,
  };
}

function makeDocsFixture(): DocumentDTO[] {
  return [
    makeDoc({ id: "d1", name: "score-ana.pdf", analysis_party_id: "p-tenant", analysis_criterion: "score", category: "comprovante", status: "assinado" }),
    makeDoc({ id: "d2", name: "cnd-ana.pdf", analysis_party_id: "p-tenant", analysis_criterion: "cnd", category: "fiscal", status: "assinado" }),
    makeDoc({ id: "d3", name: "parecer-ana.pdf", analysis_party_id: "p-tenant", analysis_criterion: "legal_opinion", category: "juridico", status: "assinado" }),
    makeDoc({ id: "d4", name: "holerite-ana.pdf", analysis_party_id: "p-tenant", analysis_criterion: "income", category: "comprovante", status: "assinado" }),
    makeDoc({ id: "d5", name: "parecer-geral.pdf", category: "juridico", status: "pendente" }),
  ];
}

describe("Relatório e infográfico de análise de Due Diligence", () => {
  it("consolida indicadores, faixas de score, comprometimento de renda e pendências", () => {
    const deal = makeDealFixture();
    const report = buildAnalysisReportData({
      dealDetails: deal,
      aggregateDueDiligence: deal.due_diligence,
      documents: makeDocsFixture(),
      checklistItems: deal.checklist,
      dealMeta: { property: "Apto Jardins 110m²", client: "Ana Paula" },
      analysisPolicy: ALL_REQUIRED_POLICY,
      now: new Date("2026-12-02T15:30:00.000Z"),
    });

    expect(report.dealCode).toBe("NEG-2048");
    expect(report.propertyLabel).toBe("Apto Jardins 110m²");
    expect(report.verdict.code).toBe("APPROVED_WITH_PENDING");
    expect(report.verdict.label).toBe("Aprovado com pendências");
    expect(report.kpis.partiesCount).toBe(2);
    expect(report.kpis.filledCriteria).toBe(7);
    expect(report.kpis.completedCriteria).toBe(4);
    expect(report.kpis.completionPct).toBe(50);
    expect(report.kpis.averageScore).toBe(665);
    expect(report.scoreTiers).toEqual({ favorable: 1, moderate: 1, risk: 0, missing: 0 });
    expect(report.checklistBreakdown).toMatchObject({ total: 2, approved: 1, rejected: 1 });
    expect(report.parties[0].incomeCommitmentPct).toBe(25);
    expect(report.parties[0].criteria[0].reviewStatus).toBe("approved");
    expect(report.pendencies).toHaveLength(4);
    expect(report.generalDocuments).toHaveLength(1);

    const summaryText = buildAnalysisReportSummaryText(report);
    expect(summaryText).toContain("NEG-2048");
    expect(summaryText).toContain("Score médio: 665 pts");
    expect(summaryText).toContain("Carlos Eduardo (Fiador/Avalista)");
  });

  it("gera infográfico SVG válido com escapamento XML e todos os blocos", () => {
    const deal = makeDealFixture();
    const report = buildAnalysisReportData({
      dealDetails: deal,
      aggregateDueDiligence: deal.due_diligence,
      documents: makeDocsFixture(),
      dealMeta: { property: "Cobertura <Centro> & Garden" },
    });

    const svg = buildAnalysisInfographicSvg(report);
    expect(svg).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(svg).toContain("<svg");
    expect(svg).toContain("Ana Paula &lt;Silva&gt; &amp; Cia");
    expect(svg).toContain("Cobertura &lt;Centro&gt; &amp; Garden");
    expect(svg).toContain("50%");
    expect(svg).toContain("DOSSIÊ INDIVIDUAL DAS PARTES (2)");
  });

  it("gera PDF padrão A4 em Blob válido usando jsPDF", async () => {
    const deal = makeDealFixture();
    const report = buildAnalysisReportData({
      dealDetails: deal,
      aggregateDueDiligence: deal.due_diligence,
      documents: makeDocsFixture(),
      dealMeta: { property: "Apto Jardins 110m²" },
      generatedBy: "Marina Gestora",
      usersById: { "user-1": "Lucas Analista" },
    });

    const blob = await exportAnalysisReportPdf(report);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
    expect(blob.type).toContain("pdf");
  });

  it("considera critérios dispensados como resolvidos no momento do relatório e sinaliza reprovações", () => {
    const deal = makeDealFixture();
    deal.parties = [
      {
        id: "p-only",
        name: "Camila Ferreira Duarte",
        email: "camila@example.com",
        document: "12345678901",
        role: "tenant",
        is_primary: true,
        created_at: "2026-12-01T10:00:00.000Z",
        updated_at: "2026-12-02T21:45:00.000Z",
        due_diligence: {
          status: "PENDING",
          score_serasa: 900,
          cnd_status: "",
          criteria: {
            score: {
              status: "approved",
              reviewed_by: "rev-1",
              reviewed_at: "2026-12-02T21:40:00.000Z",
              notes: "Score excelente confirmado",
            },
            cnd: {
              status: "waived",
              reviewed_by: "rev-1",
              reviewed_at: "2026-12-02T21:42:00.000Z",
              notes: "CND dispensada para locação com caução",
            },
          },
          updated_at: "2026-12-02T21:45:00.000Z",
        },
      },
    ];

    const docs: DocumentDTO[] = [
      makeDoc({
        id: "doc-score",
        name: "serasa-camila.pdf",
        analysis_party_id: "p-only",
        analysis_criterion: "score",
        category: "comprovante",
        status: "assinado",
        uploaded_by: "rev-2",
        upload_date: "2026-12-02T21:35:00.000Z",
      }),
    ];

    const waivedReport = buildAnalysisReportData({
      dealDetails: deal,
      aggregateDueDiligence: deal.due_diligence,
      documents: docs,
      usersById: { "rev-1": "Mariana Auditora", "rev-2": "Rafael Operador" },
      generatedBy: "Marina Gestora",
      analysisPolicy: ALL_REQUIRED_POLICY,
      now: new Date("2026-12-02T21:50:00.000Z"),
    });

    const cndDim = waivedReport.dimensionReadiness.find((d) => d.criterion === "cnd");
    expect(cndDim).toMatchObject({ completedCount: 1, waivedCount: 1, completionPct: 100 });
    expect(waivedReport.kpis.completedCriteria).toBe(2);
    expect(waivedReport.kpis.completionPct).toBe(50);
    expect(waivedReport.governance.waivedCount).toBe(1);
    expect(waivedReport.governance.approvedReviewCount).toBe(1);
    expect(waivedReport.pendencies.some((p) => p.criterion === "cnd")).toBe(false);

    const party = waivedReport.parties[0];
    const cndCrit = party.criteria.find((c) => c.criterion === "cnd");
    const scoreCrit = party.criteria.find((c) => c.criterion === "score");
    expect(cndCrit).toMatchObject({
      isWaived: true,
      isResolved: true,
      displayValue: "Dispensado pela revisão",
      reviewStatusLabel: "Dispensado",
      reviewedByName: "Mariana Auditora",
      reviewNotes: "CND dispensada para locação com caução",
    });
    expect(scoreCrit?.evidences[0]).toMatchObject({
      name: "serasa-camila.pdf",
      uploadedByName: "Rafael Operador",
    });

    // Sinaliza reprovação quando algum critério está reprovado
    deal.parties[0].due_diligence!.criteria!.legal_opinion = {
      status: "rejected",
      reviewed_by: "rev-jur",
      reviewed_at: "2026-12-02T21:48:00.000Z",
      notes: "Restrição identificada em matrícula",
    };
    const rejectedReport = buildAnalysisReportData({
      dealDetails: deal,
      aggregateDueDiligence: deal.due_diligence,
      documents: docs,
      usersById: { "rev-1": "Mariana Auditora", "rev-jur": "Dra. Beatriz" },
    });
    expect(rejectedReport.verdict.code).toBe("REJECTED");
    expect(rejectedReport.governance.rejectedCount).toBe(1);
    expect(rejectedReport.pendencies).toContainEqual(
      expect.objectContaining({
        criterion: "legal_opinion",
        reason: "rejected",
        reasonLabel: "Reprovado na revisão",
      }),
    );
  });

  it("consolida governança, estado real do checklist e trilha de auditoria no texto e SVG", () => {
    const deal = makeDealFixture();
    deal.checklist = [
      ...deal.checklist!,
      {
        id: "chk-3",
        storage_key: "",
        name: "Certidão de Estado Civil",
        category: "pessoal",
        party_id: "p-tenant",
        status: "PENDING",
        required: false,
        solicited: false,
      },
      {
        id: "chk-4",
        storage_key: "",
        name: "Extrato Bancário",
        category: "financeiro",
        party_id: "p-guarantor",
        status: "PENDING",
        required: true,
        solicited: true,
        solicited_at: "2026-12-02T10:00:00.000Z",
      },
    ];

    const report = buildAnalysisReportData({
      dealDetails: deal,
      aggregateDueDiligence: deal.due_diligence,
      documents: makeDocsFixture(),
      checklistItems: deal.checklist,
      generatedBy: "Marina Gestora",
      usersById: { "auditor-1": "Carlos Compliance", "user-1": "Lucas Analista" },
      auditLogs: [
        {
          id: "aud-1",
          tenant_id: "tenant-1",
          entity_type: "checklist",
          entity_id: "chk-1",
          action: "checklist.approved",
          actor_id: "auditor-1",
          actor_type: "user",
          metadata: { item_name: "RG ou CNH" },
          created_at: "2026-12-02T19:00:00.000Z",
        },
      ],
      now: new Date("2026-12-02T20:00:00.000Z"),
    });

    expect(report.governance.generatedByName).toBe("Marina Gestora");
    expect(report.checklistBreakdown).toMatchObject({
      total: 4,
      approved: 1,
      rejected: 1,
      pending: 2,
      solicitedPending: 1,
    });
    expect(report.checklistItems.find((i) => i.id === "chk-1")?.validatorName).toBe("Carlos Compliance");
    expect(report.checklistItems.find((i) => i.id === "chk-3")?.statusLabel).toBe("A solicitar");
    expect(report.checklistItems.find((i) => i.id === "chk-4")?.statusLabel).toBe("Solicitado");
    expect(report.auditTimeline[0]).toMatchObject({
      actorName: "Carlos Compliance",
      actionLabel: "Documento aprovado",
      targetLabel: "RG ou CNH",
    });

    const summary = buildAnalysisReportSummaryText(report);
    expect(summary).toContain("Emitido por: Marina Gestora");
    expect(summary).toContain("TRILHA DE AUDITORIA");

    const svg = buildAnalysisInfographicSvg(report);
    expect(svg).toContain("GOVERNANÇA &amp; TRILHA DE AUDITORIA");
    expect(svg).toContain("Marina Gestora");
    expect(svg).toContain("Carlos Compliance");
  });
});
