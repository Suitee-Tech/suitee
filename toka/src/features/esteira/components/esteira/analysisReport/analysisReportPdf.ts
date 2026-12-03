import type { AnalysisReportData, ReportTone } from "./analysisReportModel";

type RgbTuple = [number, number, number];

const PDF_COLORS: Record<string, RgbTuple> = {
  ink: [15, 23, 42],
  inkSoft: [71, 85, 105],
  inkMuted: [100, 116, 139],
  border: [226, 232, 240],
  bgSoft: [248, 250, 252],
  muted: [241, 245, 249],
  white: [255, 255, 255],
  primary: [79, 70, 229],
  ok: [5, 150, 105],
  okSoft: [236, 253, 245],
  warning: [217, 119, 6],
  warningSoft: [255, 251, 235],
  critical: [220, 38, 38],
  criticalSoft: [254, 242, 242],
  info: [37, 99, 235],
  infoSoft: [239, 246, 255],
};

function toneRgb(tone: ReportTone): { fg: RgbTuple; bg: RgbTuple } {
  if (tone === "ok") return { fg: PDF_COLORS.ok, bg: PDF_COLORS.okSoft };
  if (tone === "warning") return { fg: PDF_COLORS.warning, bg: PDF_COLORS.warningSoft };
  if (tone === "critical") return { fg: PDF_COLORS.critical, bg: PDF_COLORS.criticalSoft };
  if (tone === "info") return { fg: PDF_COLORS.info, bg: PDF_COLORS.infoSoft };
  return { fg: PDF_COLORS.inkSoft, bg: PDF_COLORS.muted };
}

/**
 * Gera documento PDF executivo em formato padrão A4 com infográficos vetoriais,
 * retrato real da Due Diligence, matriz auditada por parte, checklist e trilha de auditoria.
 */
export async function exportAnalysisReportPdf(report: AnalysisReportData): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentW = pageWidth - margin * 2;
  const governance = report.governance;
  let y = 0;

  const drawPageHeader = (compact = false) => {
    if (compact) {
      doc.setFillColor(...PDF_COLORS.ink);
      doc.rect(0, 0, pageWidth, 16, "F");
      doc.setTextColor(...PDF_COLORS.white);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(`SUITEE · RELATÓRIO DE ANÁLISE (${report.dealCode})`, margin, 10);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.text(
        `${governance.generatedByName} · ${report.generatedAtLabel}`,
        pageWidth - margin,
        10,
        { align: "right" },
      );
      y = 23;
      return;
    }

    doc.setFillColor(...PDF_COLORS.ink);
    doc.rect(0, 0, pageWidth, 45, "F");
    doc.setTextColor(165, 180, 252);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text("SUITEE · RELATÓRIO PADRÃO DE ANÁLISE, GOVERNANÇA & DUE DILIGENCE", margin, 10);

    doc.setTextColor(...PDF_COLORS.white);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14.5);
    const titleLines = doc.splitTextToSize(`${report.dealCode} · ${report.propertyLabel}`, contentW - 50);
    doc.text(titleLines.slice(0, 2), margin, 18);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `${report.dealTypeLabel} · ${report.dealValueFormatted} · Etapa: ${report.dealStatusLabel} · Cadastro: ${governance.serverStatusLabel}`,
      margin,
      29,
    );
    doc.text(
      `Cliente: ${report.clientLabel} · Emitido por ${governance.generatedByName} em ${report.generatedAtLabel}`,
      margin,
      34.5,
    );
    if (governance.lastUpdatedLabel) {
      doc.text(
        `Última movimentação registrada: ${governance.lastUpdatedLabel}${governance.lastUpdatedByName ? ` (${governance.lastUpdatedByName})` : ""}`,
        margin,
        40,
      );
    }

    const badgeStyle = toneRgb(report.verdict.tone);
    const badgeW = 46;
    const badgeX = pageWidth - margin - badgeW;
    doc.setFillColor(...badgeStyle.bg);
    doc.roundedRect(badgeX, 12, badgeW, 11, 5.5, 5.5, "F");
    doc.setTextColor(...badgeStyle.fg);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.text(report.verdict.label, badgeX + badgeW / 2, 19, { align: "center" });

    y = 51;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm <= pageHeight - 16) return;
    doc.addPage();
    drawPageHeader(true);
  };

  drawPageHeader(false);

  // Executive Verdict & Live Snapshot Summary Box
  const summaryLines = doc.splitTextToSize(report.verdict.summary, contentW - 8);
  const govSummaryLine = `Decisões no momento: ${governance.approvedReviewCount} aprovado(s) · ${governance.waivedCount} dispensado(s) · ${governance.inReviewCount + governance.pendingReviewCount} em aberto · ${governance.rejectedCount} reprovado(s) · Renda declarada: ${report.kpis.totalMonthlyIncomeFormatted}`;
  const verdictBoxH = 18 + summaryLines.length * 4.4;
  doc.setFillColor(...PDF_COLORS.bgSoft);
  doc.setDrawColor(...PDF_COLORS.border);
  doc.roundedRect(margin, y, contentW, verdictBoxH, 2.5, 2.5, "FD");
  doc.setTextColor(...PDF_COLORS.ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("PARECER CONSOLIDADO & RETRATO DO MOMENTO", margin + 4, y + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLORS.inkSoft);
  doc.text(summaryLines, margin + 4, y + 11);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(...PDF_COLORS.ink);
  doc.text(doc.splitTextToSize(govSummaryLine, contentW - 8)[0] ?? govSummaryLine, margin + 4, y + verdictBoxH - 3.5);
  y += verdictBoxH + 5;

  // 4 Infographic KPI Boxes
  const kpiGap = 3.5;
  const kpiW = (contentW - kpiGap * 3) / 4;
  const kpiH = 21;
  const kpiItems: Array<{ label: string; value: string; sub: string; accent: RgbTuple }> = [
    {
      label: "PRONTIDÃO",
      value: `${report.kpis.completionPct}%`,
      sub: `${report.kpis.completedCriteria}/${report.kpis.totalCriteria} atendidos (${governance.waivedCount} disp.)`,
      accent: PDF_COLORS.ok,
    },
    {
      label: "PARTES",
      value: String(report.kpis.partiesCount),
      sub: `${report.kpis.evidencesCount} anexo(s) · ${report.generalDocuments.length} apoio`,
      accent: PDF_COLORS.primary,
    },
    {
      label: "SCORE MÉDIO",
      value: report.kpis.averageScore !== null ? `${report.kpis.averageScore} pts` : "—",
      sub: `${report.scoreTiers.favorable} favorável · ${report.scoreTiers.risk} risco`,
      accent: PDF_COLORS.info,
    },
    {
      label: "CHECKLIST",
      value: `${report.checklistBreakdown.approved}/${report.checklistBreakdown.total}`,
      sub: `${report.kpis.checklistPct}% aprov. · ${report.checklistBreakdown.solicitedPending} solic.`,
      accent: PDF_COLORS.warning,
    },
  ];

  kpiItems.forEach((kpi, idx) => {
    const kx = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(...PDF_COLORS.white);
    doc.setDrawColor(...PDF_COLORS.border);
    doc.roundedRect(kx, y, kpiW, kpiH, 2, 2, "FD");
    doc.setFillColor(...kpi.accent);
    doc.rect(kx, y, kpiW, 1.8, "F");
    doc.setTextColor(...PDF_COLORS.inkMuted);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.text(kpi.label, kx + 3, y + 6.5);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(kpi.value, kx + 3, y + 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...PDF_COLORS.inkSoft);
    doc.text(doc.splitTextToSize(kpi.sub, kpiW - 5)[0] ?? kpi.sub, kx + 3, y + 18);
  });
  y += kpiH + 6;

  // Infographic Dimension Bars + Score & Checklist Distribution
  ensureSpace(46);
  const blockW = (contentW - 4) / 2;
  const blockH = 44;

  // Left block: Dimension readiness
  doc.setFillColor(...PDF_COLORS.white);
  doc.setDrawColor(...PDF_COLORS.border);
  doc.roundedRect(margin, y, blockW, blockH, 2.5, 2.5, "FD");
  doc.setTextColor(...PDF_COLORS.ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("PRONTIDÃO POR DIMENSÃO", margin + 4, y + 7);

  report.dimensionReadiness.forEach((dim, i) => {
    const dy = y + 13 + i * 7.5;
    const barW = blockW - 8;
    const filledW = dim.totalParties > 0 ? (dim.filledCount / dim.totalParties) * barW : 0;
    const compW = dim.totalParties > 0 ? (dim.completedCount / dim.totalParties) * barW : 0;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(dim.label, margin + 4, dy);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.inkSoft);
    const dimText = `${dim.completedCount}/${dim.totalParties} (${dim.completionPct}%)${dim.waivedCount > 0 ? ` · ${dim.waivedCount}d` : ""}`;
    doc.text(dimText, margin + blockW - 4, dy, { align: "right" });
    doc.setFillColor(...PDF_COLORS.muted);
    doc.roundedRect(margin + 4, dy + 1.5, barW, 2.4, 1, 1, "F");
    if (filledW > 0) {
      doc.setFillColor(...PDF_COLORS.info);
      doc.roundedRect(margin + 4, dy + 1.5, filledW, 2.4, 1, 1, "F");
    }
    if (compW > 0) {
      doc.setFillColor(...PDF_COLORS.ok);
      doc.roundedRect(margin + 4, dy + 1.5, compW, 2.4, 1, 1, "F");
    }
  });

  // Right block: Score & Checklist summary
  const rx = margin + blockW + 4;
  doc.setFillColor(...PDF_COLORS.white);
  doc.setDrawColor(...PDF_COLORS.border);
  doc.roundedRect(rx, y, blockW, blockH, 2.5, 2.5, "FD");
  doc.setTextColor(...PDF_COLORS.ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("SAÚDE DE CRÉDITO & CHECKLIST", rx + 4, y + 7);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.inkSoft);
  doc.text("Faixas de Score", rx + 4, y + 14);
  const trackW = blockW - 8;
  doc.setFillColor(...PDF_COLORS.muted);
  doc.roundedRect(rx + 4, y + 16, trackW, 3.2, 1.5, 1.5, "F");
  const scoreTotal = Math.max(1, report.kpis.partiesCount);
  let sx = rx + 4;
  [
    { count: report.scoreTiers.favorable, color: PDF_COLORS.ok },
    { count: report.scoreTiers.moderate, color: PDF_COLORS.warning },
    { count: report.scoreTiers.risk, color: PDF_COLORS.critical },
  ].forEach((seg) => {
    if (seg.count <= 0) return;
    const sw = (seg.count / scoreTotal) * trackW;
    doc.setFillColor(...seg.color);
    doc.rect(sx, y + 16, sw, 3.2, "F");
    sx += sw;
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(
    `Favorável: ${report.scoreTiers.favorable} · Moderado: ${report.scoreTiers.moderate} · Risco: ${report.scoreTiers.risk} · Sem score: ${report.scoreTiers.missing}`,
    rx + 4,
    y + 23,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.text("Checklist Documental", rx + 4, y + 30);
  doc.setFillColor(...PDF_COLORS.muted);
  doc.roundedRect(rx + 4, y + 32, trackW, 3.2, 1.5, 1.5, "F");
  const chkTotal = Math.max(1, report.checklistBreakdown.total);
  let cx = rx + 4;
  [
    { count: report.checklistBreakdown.approved, color: PDF_COLORS.ok },
    { count: report.checklistBreakdown.uploaded, color: PDF_COLORS.info },
    { count: report.checklistBreakdown.pending, color: PDF_COLORS.warning },
    { count: report.checklistBreakdown.rejected, color: PDF_COLORS.critical },
  ].forEach((seg) => {
    if (seg.count <= 0) return;
    const cw = (seg.count / chkTotal) * trackW;
    doc.setFillColor(...seg.color);
    doc.rect(cx, y + 32, cw, 3.2, "F");
    cx += cw;
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(
    `Aprov.: ${report.checklistBreakdown.approved} · Análise: ${report.checklistBreakdown.uploaded} · Solic.: ${report.checklistBreakdown.solicitedPending} · Pend.: ${report.checklistBreakdown.pending} · Recus.: ${report.checklistBreakdown.rejected}`,
    rx + 4,
    y + 39,
  );
  y += blockH + 7;

  // Party-by-party Dossiers (2x2 grid per party for readable governance details)
  ensureSpace(14);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...PDF_COLORS.ink);
  doc.text(`DOSSIÊ INDIVIDUAL DAS PARTES (${report.parties.length})`, margin, y);
  y += 5;

  for (const party of report.parties) {
    const critGap = 3;
    const critW = (contentW - 8 - critGap) / 2;
    const critH = 26;
    const cardH = 19 + critH * 2 + critGap + 4;
    ensureSpace(cardH + 3);
    const pStyle = toneRgb(party.overallTone);

    doc.setFillColor(...PDF_COLORS.white);
    doc.setDrawColor(...PDF_COLORS.border);
    doc.roundedRect(margin, y, contentW, cardH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(party.name, margin + 4, y + 6.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...PDF_COLORS.inkSoft);
    const metaText = `${party.roleLabel} · Doc: ${party.documentFormatted} · ${party.completedCount}/${party.criteria.length} atendidos${party.email ? ` · ${party.email}` : ""}`;
    doc.text(doc.splitTextToSize(metaText, contentW - 44)[0] ?? metaText, margin + 4, y + 11.2);

    const updatedText = party.lastUpdatedAtLabel
      ? `Última revisão/atualização: ${party.lastUpdatedAtLabel}${party.lastUpdatedByName ? ` por ${party.lastUpdatedByName}` : ""}`
      : "Sem registro de alteração individual.";
    doc.setFontSize(7.2);
    doc.setTextColor(...PDF_COLORS.inkMuted);
    doc.text(doc.splitTextToSize(updatedText, contentW - 44)[0] ?? updatedText, margin + 4, y + 15.4);

    doc.setFillColor(...pStyle.bg);
    doc.roundedRect(margin + contentW - 36, y + 3.5, 32, 6.5, 3, 3, "F");
    doc.setTextColor(...pStyle.fg);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.text(party.overallStatusLabel, margin + contentW - 20, y + 7.8, { align: "center" });

    party.criteria.forEach((c, cIdx) => {
      const col = cIdx % 2;
      const row = Math.floor(cIdx / 2);
      const boxX = margin + 4 + col * (critW + critGap);
      const boxY = y + 18.5 + row * (critH + critGap);
      const cStyle = toneRgb(c.tone);
      doc.setFillColor(...PDF_COLORS.bgSoft);
      doc.setDrawColor(...PDF_COLORS.border);
      doc.roundedRect(boxX, boxY, critW, critH, 1.5, 1.5, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(...PDF_COLORS.inkMuted);
      doc.text(c.label.toUpperCase(), boxX + 2.5, boxY + 4.5);

      doc.setFillColor(...cStyle.bg);
      doc.roundedRect(boxX + critW - 27, boxY + 1.8, 24.5, 4.4, 2, 2, "F");
      doc.setTextColor(...cStyle.fg);
      doc.setFontSize(6.5);
      doc.text(c.reviewStatusLabel, boxX + critW - 14.75, boxY + 4.9, { align: "center" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      doc.setTextColor(...PDF_COLORS.ink);
      doc.text(doc.splitTextToSize(c.displayValue, critW - 5)[0] ?? c.displayValue, boxX + 2.5, boxY + 10.2);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(...PDF_COLORS.inkSoft);
      const insightLine = c.insight
        ? `${c.insight} · ${c.evidenceCount} anexo(s)`
        : `${c.evidenceCount} comprovante(s)`;
      doc.text(doc.splitTextToSize(insightLine, critW - 5)[0] ?? insightLine, boxX + 2.5, boxY + 14.8);

      const reviewMeta =
        c.reviewedByName || c.reviewedAtLabel
          ? `Revisão: ${c.reviewedByName ?? "Operador"}${c.reviewedAtLabel ? ` em ${c.reviewedAtLabel}` : ""}`
          : "Sem revisão individual registrada";
      doc.setTextColor(...PDF_COLORS.inkMuted);
      doc.text(doc.splitTextToSize(reviewMeta, critW - 5)[0] ?? reviewMeta, boxX + 2.5, boxY + 19.2);

      const tailLine = c.reviewNotes
        ? `Obs.: ${c.reviewNotes}`
        : c.evidences[0]
          ? `Anexo: ${c.evidences[0].name}${c.evidences[0].uploadedByName ? ` (${c.evidences[0].uploadedByName})` : ""}`
          : "";
      if (tailLine) {
        doc.text(doc.splitTextToSize(tailLine, critW - 5)[0] ?? tailLine, boxX + 2.5, boxY + 23.4);
      }
    });

    y += cardH + 4;
  }

  // Checklist Items Detail Table
  if (report.checklistItems.length > 0) {
    ensureSpace(16);
    y += 2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(`CHECKLIST DOCUMENTAL — ESTADO DO MOMENTO (${report.checklistItems.length})`, margin, y);
    y += 5;

    for (const item of report.checklistItems) {
      ensureSpace(9.5);
      const metaParts = [
        item.partyName,
        item.required ? "Obrigatório" : "Opcional",
        item.solicitedAtLabel ? `Solic. ${item.solicitedAtLabel}` : null,
        item.uploadedAtLabel
          ? `Envio${item.uploadedByName ? ` ${item.uploadedByName}` : ""} ${item.uploadedAtLabel}`
          : null,
        item.reviewedAtLabel
          ? `Valid.${item.validatorName ? ` ${item.validatorName}` : ""} ${item.reviewedAtLabel}`
          : null,
      ].filter(Boolean);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...PDF_COLORS.ink);
      doc.text(`• ${item.name}`, margin + 1.5, y);

      const stStyle = toneRgb(item.tone);
      doc.setTextColor(...stStyle.fg);
      doc.setFontSize(7.5);
      doc.text(item.statusLabel, pageWidth - margin, y, { align: "right" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...PDF_COLORS.inkMuted);
      const line = metaParts.join(" · ");
      doc.text(doc.splitTextToSize(line, contentW - 8)[0] ?? line, margin + 4, y + 3.8);
      y += 8.2;
    }
  }

  // Pendencies list
  if (report.pendencies.length > 0) {
    ensureSpace(18);
    y += 2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(`PENDÊNCIAS ABERTAS (${report.pendencies.length})`, margin, y);
    y += 5;

    for (const p of report.pendencies) {
      ensureSpace(6.5);
      const dotColor = p.reason === "missing_evidence" ? PDF_COLORS.warning : PDF_COLORS.critical;
      doc.setFillColor(...dotColor);
      doc.circle(margin + 2.5, y - 1, 1.1, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(...PDF_COLORS.ink);
      const line = `${p.partyName} (${p.roleLabel}) — ${p.criterionLabel}: ${p.reasonLabel}`;
      doc.text(doc.splitTextToSize(line, contentW - 8)[0] ?? line, margin + 6, y);
      y += 5.2;
    }
  }

  // Supporting documents list
  if (report.generalDocuments.length > 0) {
    ensureSpace(16);
    y += 3;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(`DOCUMENTOS DE APOIO (${report.generalDocuments.length})`, margin, y);
    y += 5;

    for (const docItem of report.generalDocuments) {
      ensureSpace(6.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(...PDF_COLORS.inkSoft);
      const actorInfo = [docItem.uploadedByName, docItem.uploadedAtLabel].filter(Boolean).join(" em ");
      const line = `• ${docItem.name} (${docItem.categoryLabel} · ${docItem.statusLabel}${actorInfo ? ` · ${actorInfo}` : ""})`;
      doc.text(doc.splitTextToSize(line, contentW - 4)[0] ?? line, margin + 2, y);
      y += 5;
    }
  }

  // Governance & Audit Trail
  ensureSpace(18);
  y += 3;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...PDF_COLORS.ink);
  doc.text(`TRILHA DE AUDITORIA E GOVERNANÇA (${report.auditTimeline.length})`, margin, y);
  y += 5;

  if (report.auditTimeline.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.inkMuted);
    doc.text("Nenhum evento de revisão ou alteração registrado até o momento desta extração.", margin + 2, y);
    y += 5;
  } else {
    for (const ev of report.auditTimeline.slice(0, 35)) {
      ensureSpace(9.5);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.8);
      doc.setTextColor(...PDF_COLORS.ink);
      const head = `${ev.timestampLabel} · ${ev.actorName} — ${ev.actionLabel} (${ev.targetLabel})`;
      doc.text(doc.splitTextToSize(head, contentW - 4)[0] ?? head, margin + 2, y);
      if (ev.details) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.2);
        doc.setTextColor(...PDF_COLORS.inkSoft);
        doc.text(doc.splitTextToSize(ev.details, contentW - 6)[0] ?? ev.details, margin + 4, y + 3.7);
        y += 8;
      } else {
        y += 5.2;
      }
    }
  }

  // Running page footers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...PDF_COLORS.border);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_COLORS.inkMuted);
    doc.text(
      `Suitee · Dossiê consolidado (${report.dealCode}) · Emitido por ${governance.generatedByName}`,
      margin,
      pageHeight - 7,
    );
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - margin, pageHeight - 7, { align: "right" });
  }

  return doc.output("blob");
}
