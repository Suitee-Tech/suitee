import type { AnalysisReportData, ReportTone } from "./analysisReportModel";

const PALETTE = {
  bg: "#f8fafc",
  card: "#ffffff",
  border: "#e2e8f0",
  muted: "#f1f5f9",
  ink: "#0f172a",
  inkSoft: "#475569",
  inkMuted: "#64748b",
  primary: "#4f46e5",
  primarySoft: "#eef2ff",
  ok: "#059669",
  okSoft: "#ecfdf5",
  warning: "#d97706",
  warningSoft: "#fffbeb",
  critical: "#dc2626",
  criticalSoft: "#fef2f2",
  info: "#2563eb",
  infoSoft: "#eff6ff",
  pending: "#64748b",
  pendingSoft: "#f1f5f9",
};

function toneColors(tone: ReportTone): { fg: string; bg: string } {
  if (tone === "ok") return { fg: PALETTE.ok, bg: PALETTE.okSoft };
  if (tone === "warning") return { fg: PALETTE.warning, bg: PALETTE.warningSoft };
  if (tone === "critical") return { fg: PALETTE.critical, bg: PALETTE.criticalSoft };
  if (tone === "info") return { fg: PALETTE.info, bg: PALETTE.infoSoft };
  return { fg: PALETTE.pending, bg: PALETTE.pendingSoft };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/**
 * Gera um infográfico vetorial SVG autônomo consolidando métricas, barras de
 * prontidão, distribuição de score/checklist, governança e dossiê completo por parte.
 */
export function buildAnalysisInfographicSvg(report: AnalysisReportData): string {
  const width = 1200;
  const pad = 36;
  const contentWidth = width - pad * 2;
  const partyCols = 2;
  const colGap = 20;
  const partyCardW = (contentWidth - colGap) / partyCols;
  const partyCardH = 264;
  const partyRows = Math.max(1, Math.ceil(report.parties.length / partyCols));
  const partyGridStartY = 656;
  const partyGridHeight = report.parties.length > 0 ? partyRows * (partyCardH + 16) : 110;
  const pendenciesStartY = partyGridStartY + partyGridHeight + 24;
  const visiblePendencies = report.pendencies.slice(0, 10);
  const pendenciesHeight =
    visiblePendencies.length > 0 ? 78 + visiblePendencies.length * 26 : 86;

  const auditStartY = pendenciesStartY + pendenciesHeight + 22;
  const visibleAudit = report.auditTimeline.slice(0, 8);
  const auditHeight = visibleAudit.length > 0 ? 78 + visibleAudit.length * 28 : 84;
  const totalHeight = auditStartY + auditHeight + 62;

  const verdictStyle = toneColors(report.verdict.tone);
  const ringRadius = 54;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDash = (report.kpis.completionPct / 100) * ringCircumference;
  const governance = report.governance;

  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}" font-family="Figtree, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif">`,
    `<title>Infográfico de Análise e Due Diligence — ${escapeXml(report.dealCode)}</title>`,
    `<desc>Relatório consolidado gerado pelo Suitee por ${escapeXml(governance.generatedByName)} em ${escapeXml(report.generatedAtLabel)}</desc>`,
    `<rect width="${width}" height="${totalHeight}" fill="${PALETTE.bg}" />`,
  ];

  // 1. Header Banner
  const lastMoveText = governance.lastUpdatedLabel
    ? ` · Última movimentação: ${governance.lastUpdatedLabel}${governance.lastUpdatedByName ? ` (${governance.lastUpdatedByName})` : ""}`
    : "";
  parts.push(
    `<rect x="${pad}" y="28" width="${contentWidth}" height="142" rx="18" fill="${PALETTE.ink}" />`,
    `<text x="${pad + 28}" y="58" font-size="12" font-weight="700" fill="#a5b4fc" letter-spacing="1.4">SUITEE · DOSSIÊ EXECUTIVO DE DUE DILIGENCE &amp; GOVERNANÇA</text>`,
    `<text x="${pad + 28}" y="90" font-size="24" font-weight="800" fill="#ffffff">${escapeXml(truncateText(`${report.dealCode} · ${report.propertyLabel}`, 56))}</text>`,
    `<text x="${pad + 28}" y="116" font-size="13" fill="#cbd5e1">${escapeXml(`${report.dealTypeLabel} · ${report.dealValueFormatted} · Etapa: ${report.dealStatusLabel} · Cadastro: ${governance.serverStatusLabel}`)}</text>`,
    `<text x="${pad + 28}" y="138" font-size="12" fill="#94a3b8">${escapeXml(truncateText(`Cliente: ${report.clientLabel} · Emitido por ${governance.generatedByName} em ${report.generatedAtLabel}${lastMoveText}`, 112))}</text>`,
    `<text x="${pad + 28}" y="156" font-size="11" fill="#a5b4fc">${escapeXml(`Revisão no momento: ${governance.approvedReviewCount} aprovado(s) · ${governance.waivedCount} dispensado(s) · ${governance.inReviewCount + governance.pendingReviewCount} em aberto · ${governance.rejectedCount} reprovado(s)`)}</text>`,
    `<rect x="${width - pad - 246}" y="52" width="218" height="44" rx="22" fill="${verdictStyle.bg}" />`,
    `<text x="${width - pad - 137}" y="79" text-anchor="middle" font-size="14" font-weight="800" fill="${verdictStyle.fg}">${escapeXml(truncateText(report.verdict.label, 24))}</text>`,
  );

  // 2. Hero Readiness Ring + 4 KPI Cards
  const heroY = 190;
  const heroH = 168;
  parts.push(
    `<rect x="${pad}" y="${heroY}" width="320" height="${heroH}" rx="16" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
    `<circle cx="${pad + 86}" cy="${heroY + 84}" r="${ringRadius}" fill="none" stroke="${PALETTE.muted}" stroke-width="14" />`,
    `<circle cx="${pad + 86}" cy="${heroY + 84}" r="${ringRadius}" fill="none" stroke="${verdictStyle.fg}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${ringDash.toFixed(1)} ${ringCircumference.toFixed(1)}" transform="rotate(-90 ${pad + 86} ${heroY + 84})" />`,
    `<text x="${pad + 86}" y="${heroY + 89}" text-anchor="middle" font-size="24" font-weight="800" fill="${PALETTE.ink}">${report.kpis.completionPct}%</text>`,
    `<text x="${pad + 162}" y="${heroY + 56}" font-size="12" font-weight="700" fill="${PALETTE.inkMuted}">PRONTIDÃO</text>`,
    `<text x="${pad + 162}" y="${heroY + 80}" font-size="18" font-weight="800" fill="${PALETTE.ink}">${report.kpis.completedCriteria}/${report.kpis.totalCriteria}</text>`,
    `<text x="${pad + 162}" y="${heroY + 100}" font-size="12" fill="${PALETTE.inkSoft}">critérios atendidos</text>`,
    `<text x="${pad + 162}" y="${heroY + 120}" font-size="11" fill="${PALETTE.inkSoft}">${report.kpis.filledCriteria} obrig. · ${governance.waivedCount} disp.${report.kpis.optionalCriteria > 0 ? ` · ${report.kpis.optionalCriteria} opc.` : ""}</text>`,
  );

  const kpiCards = [
    {
      label: "PARTES ANALISADAS",
      value: String(report.kpis.partiesCount),
      sub: `${report.kpis.evidencesCount} comprovante(s) anexado(s)`,
      accent: PALETTE.primary,
    },
    {
      label: "SCORE MÉDIO",
      value: report.kpis.averageScore !== null ? `${report.kpis.averageScore} pts` : "—",
      sub: `${report.scoreTiers.favorable} favorável · ${report.scoreTiers.risk} risco elevado`,
      accent: PALETTE.info,
    },
    {
      label: "CHECKLIST DOCUMENTAL",
      value: `${report.checklistBreakdown.approved}/${report.checklistBreakdown.total}`,
      sub: `${report.kpis.checklistPct}% aprovado · ${report.checklistBreakdown.solicitedPending} solicitado(s)`,
      accent: PALETTE.ok,
    },
    {
      label: "RENDA DECLARADA",
      value: truncateText(report.kpis.totalMonthlyIncomeFormatted, 24),
      sub: `${report.kpis.declaredIncomeParties} de ${report.kpis.partiesCount} parte(s) informaram`,
      accent: PALETTE.warning,
    },
  ];
  const kpiStartX = pad + 338;
  const kpiAreaW = contentWidth - 338;
  const kpiW = (kpiAreaW - 16) / 2;
  const kpiH = (heroH - 16) / 2;

  kpiCards.forEach((kpi, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = kpiStartX + col * (kpiW + 16);
    const y = heroY + row * (kpiH + 16);
    const valueFontSize = kpi.value.length > 17 ? 15 : kpi.value.length > 13 ? 17 : 20;
    parts.push(
      `<rect x="${x}" y="${y}" width="${kpiW}" height="${kpiH}" rx="14" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
      `<rect x="${x}" y="${y}" width="5" height="${kpiH}" rx="3" fill="${kpi.accent}" />`,
      `<text x="${x + 18}" y="${y + 24}" font-size="11" font-weight="700" fill="${PALETTE.inkMuted}">${escapeXml(kpi.label)}</text>`,
      `<text x="${x + 18}" y="${y + 50}" font-size="${valueFontSize}" font-weight="800" fill="${PALETTE.ink}">${escapeXml(kpi.value)}</text>`,
      `<text x="${x + 18}" y="${y + 66}" font-size="11" fill="${PALETTE.inkSoft}">${escapeXml(truncateText(kpi.sub, 38))}</text>`,
    );
  });

  // 3. Two-Column Analytics Row (Dimension Bars + Score/Checklist Distributions)
  const midY = 378;
  const midH = 224;
  const halfW = (contentWidth - 20) / 2;

  // Left: Dimension readiness bars
  parts.push(
    `<rect x="${pad}" y="${midY}" width="${halfW}" height="${midH}" rx="16" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
    `<text x="${pad + 22}" y="${midY + 30}" font-size="13" font-weight="800" fill="${PALETTE.ink}">PRONTIDÃO POR DIMENSÃO</text>`,
  );
  report.dimensionReadiness.forEach((dim, i) => {
    const barY = midY + 54 + i * 40;
    const barTrackW = halfW - 44;
    const filledW = dim.totalParties > 0 ? (dim.filledCount / dim.totalParties) * barTrackW : 0;
    const compW = dim.totalParties > 0 ? (dim.completedCount / dim.totalParties) * barTrackW : 0;
    const extraDim =
      dim.waivedCount > 0 ? ` (${dim.waivedCount} disp.)` : "";
    const dimLabelText =
      dim.totalParties > 0
        ? `${dim.completedCount}/${dim.totalParties} atendidos (${dim.completionPct}%)${extraDim}`
        : "Opcional (0 exig.)";
    parts.push(
      `<text x="${pad + 22}" y="${barY}" font-size="12" font-weight="700" fill="${PALETTE.ink}">${escapeXml(dim.label)}</text>`,
      `<text x="${pad + halfW - 22}" y="${barY}" text-anchor="end" font-size="11" font-weight="700" fill="${PALETTE.inkSoft}">${escapeXml(dimLabelText)}</text>`,
      `<rect x="${pad + 22}" y="${barY + 8}" width="${barTrackW}" height="10" rx="5" fill="${PALETTE.muted}" />`,
      `<rect x="${pad + 22}" y="${barY + 8}" width="${filledW.toFixed(1)}" height="10" rx="5" fill="${PALETTE.info}" />`,
      `<rect x="${pad + 22}" y="${barY + 8}" width="${compW.toFixed(1)}" height="10" rx="5" fill="${PALETTE.ok}" />`,
    );
  });

  // Right: Score tiers & Checklist stacked bars
  const rightX = pad + halfW + 20;
  const trackW = halfW - 44;
  parts.push(
    `<rect x="${rightX}" y="${midY}" width="${halfW}" height="${midH}" rx="16" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
    `<text x="${rightX + 22}" y="${midY + 30}" font-size="13" font-weight="800" fill="${PALETTE.ink}">DISTRIBUIÇÃO DE RISCO E CHECKLIST</text>`,
  );

  const scoreTotal = Math.max(1, report.kpis.partiesCount);
  const scoreSegs = [
    { label: `Favorável (${report.scoreTiers.favorable})`, count: report.scoreTiers.favorable, color: PALETTE.ok },
    { label: `Moderado (${report.scoreTiers.moderate})`, count: report.scoreTiers.moderate, color: PALETTE.warning },
    { label: `Risco (${report.scoreTiers.risk})`, count: report.scoreTiers.risk, color: PALETTE.critical },
    { label: `Sem score (${report.scoreTiers.missing})`, count: report.scoreTiers.missing, color: "#cbd5e1" },
  ];
  parts.push(`<text x="${rightX + 22}" y="${midY + 58}" font-size="12" font-weight="700" fill="${PALETTE.inkSoft}">Faixas de Score de Crédito</text>`);
  parts.push(`<rect x="${rightX + 22}" y="${midY + 66}" width="${trackW}" height="14" rx="7" fill="${PALETTE.muted}" />`);
  let sx = rightX + 22;
  for (const seg of scoreSegs) {
    if (seg.count <= 0) continue;
    const sw = (seg.count / scoreTotal) * trackW;
    parts.push(`<rect x="${sx.toFixed(1)}" y="${midY + 66}" width="${sw.toFixed(1)}" height="14" rx="2" fill="${seg.color}" />`);
    sx += sw;
  }
  scoreSegs.forEach((seg, idx) => {
    const lx = rightX + 22 + (idx % 2) * 235;
    const ly = midY + 96 + Math.floor(idx / 2) * 18;
    parts.push(
      `<circle cx="${lx + 5}" cy="${ly - 4}" r="4.5" fill="${seg.color}" />`,
      `<text x="${lx + 15}" y="${ly}" font-size="11" fill="${PALETTE.inkSoft}">${escapeXml(seg.label)}</text>`,
    );
  });

  const chkTotal = Math.max(1, report.checklistBreakdown.total);
  const chkSegs = [
    { label: `Aprovados (${report.checklistBreakdown.approved})`, count: report.checklistBreakdown.approved, color: PALETTE.ok },
    { label: `Em análise (${report.checklistBreakdown.uploaded})`, count: report.checklistBreakdown.uploaded, color: PALETTE.info },
    {
      label: `Pendentes (${report.checklistBreakdown.pending} · ${report.checklistBreakdown.solicitedPending} solic.)`,
      count: report.checklistBreakdown.pending,
      color: PALETTE.warning,
    },
    { label: `Recusados (${report.checklistBreakdown.rejected})`, count: report.checklistBreakdown.rejected, color: PALETTE.critical },
  ];
  parts.push(`<text x="${rightX + 22}" y="${midY + 146}" font-size="12" font-weight="700" fill="${PALETTE.inkSoft}">Checklist Documental (${report.checklistBreakdown.total} itens)</text>`);
  parts.push(`<rect x="${rightX + 22}" y="${midY + 154}" width="${trackW}" height="14" rx="7" fill="${PALETTE.muted}" />`);
  let cx = rightX + 22;
  for (const seg of chkSegs) {
    if (seg.count <= 0) continue;
    const cw = (seg.count / chkTotal) * trackW;
    parts.push(`<rect x="${cx.toFixed(1)}" y="${midY + 154}" width="${cw.toFixed(1)}" height="14" rx="2" fill="${seg.color}" />`);
    cx += cw;
  }
  chkSegs.forEach((seg, idx) => {
    const lx = rightX + 22 + (idx % 2) * 235;
    const ly = midY + 184 + Math.floor(idx / 2) * 18;
    parts.push(
      `<circle cx="${lx + 5}" cy="${ly - 4}" r="4.5" fill="${seg.color}" />`,
      `<text x="${lx + 15}" y="${ly}" font-size="11" fill="${PALETTE.inkSoft}">${escapeXml(truncateText(seg.label, 34))}</text>`,
    );
  });

  // 4. Section Title: Party Dossiers
  parts.push(
    `<text x="${pad}" y="${partyGridStartY - 14}" font-size="14" font-weight="800" fill="${PALETTE.ink}">DOSSIÊ INDIVIDUAL DAS PARTES (${report.parties.length})</text>`,
  );

  if (report.parties.length === 0) {
    parts.push(
      `<rect x="${pad}" y="${partyGridStartY}" width="${contentWidth}" height="74" rx="14" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
      `<text x="${width / 2}" y="${partyGridStartY + 42}" text-anchor="middle" font-size="13" fill="${PALETTE.inkSoft}">Nenhuma parte analisada cadastrada neste negócio.</text>`,
    );
  } else {
    report.parties.forEach((party, idx) => {
      const col = idx % partyCols;
      const row = Math.floor(idx / partyCols);
      const x = pad + col * (partyCardW + colGap);
      const y = partyGridStartY + row * (partyCardH + 16);
      const pColors = toneColors(party.overallTone);
      const updatedLine = party.lastUpdatedAtLabel
        ? `Atual. ${party.lastUpdatedAtLabel}${party.lastUpdatedByName ? ` · ${party.lastUpdatedByName}` : ""}`
        : `${party.completedCount}/${party.requiredCount} obrig. atendidos`;

      parts.push(
        `<rect x="${x}" y="${y}" width="${partyCardW}" height="${partyCardH}" rx="14" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
        `<text x="${x + 18}" y="${y + 26}" font-size="15" font-weight="800" fill="${PALETTE.ink}">${escapeXml(truncateText(party.name, 30))}</text>`,
        `<text x="${x + 18}" y="${y + 43}" font-size="11" fill="${PALETTE.inkSoft}">${escapeXml(truncateText(`${party.roleLabel} · Doc: ${party.documentFormatted} · ${updatedLine}`, 62))}</text>`,
        `<rect x="${x + partyCardW - 122}" y="${y + 12}" width="104" height="24" rx="12" fill="${pColors.bg}" />`,
        `<text x="${x + partyCardW - 70}" y="${y + 28}" text-anchor="middle" font-size="11" font-weight="700" fill="${pColors.fg}">${escapeXml(truncateText(party.overallStatusLabel, 14))}</text>`,
      );

      const tileW = (partyCardW - 46) / 2;
      const tileH = 92;
      party.criteria.forEach((c, cIdx) => {
        const tc = cIdx % 2;
        const tr = Math.floor(cIdx / 2);
        const tx = x + 18 + tc * (tileW + 10);
        const ty = y + 58 + tr * (tileH + 10);
        const cTone = toneColors(c.tone);
        const subText = c.insight
          ? `${c.insight} · ${c.evidenceCount} anexo(s)`
          : `${c.reviewStatusLabel} · ${c.evidenceCount} anexo(s)`;
        const firstEvidence = c.evidences[0];
        const govText =
          c.reviewedByName || c.reviewedAtLabel
            ? `Rev: ${c.reviewedByName ?? "Operador"}${c.reviewedAtLabel ? ` (${c.reviewedAtLabel})` : ""}`
            : firstEvidence?.uploadedByName
              ? `Anexo: ${firstEvidence.uploadedByName}${firstEvidence.uploadedAtLabel ? ` (${firstEvidence.uploadedAtLabel})` : ""}`
              : "Sem revisão registrada";

        parts.push(
          `<rect x="${tx}" y="${ty}" width="${tileW}" height="${tileH}" rx="10" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
          `<text x="${tx + 10}" y="${ty + 17}" font-size="11" font-weight="700" fill="${PALETTE.inkMuted}">${escapeXml(c.label.toUpperCase())}</text>`,
          `<rect x="${tx + tileW - 92}" y="${ty + 6}" width="82" height="16" rx="8" fill="${cTone.bg}" />`,
          `<text x="${tx + tileW - 51}" y="${ty + 17}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${cTone.fg}">${escapeXml(truncateText(c.reviewStatusLabel, 12))}</text>`,
          `<text x="${tx + 10}" y="${ty + 38}" font-size="13" font-weight="800" fill="${PALETTE.ink}">${escapeXml(truncateText(c.displayValue, 26))}</text>`,
          `<text x="${tx + 10}" y="${ty + 56}" font-size="11" fill="${PALETTE.inkSoft}">${escapeXml(truncateText(subText, 32))}</text>`,
          `<text x="${tx + 10}" y="${ty + 74}" font-size="10.5" fill="${PALETTE.inkMuted}">${escapeXml(truncateText(govText, 34))}</text>`,
        );
      });
    });
  }

  // 5. Pendencies Banner
  parts.push(
    `<rect x="${pad}" y="${pendenciesStartY}" width="${contentWidth}" height="${pendenciesHeight}" rx="14" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
    `<text x="${pad + 20}" y="${pendenciesStartY + 28}" font-size="13" font-weight="800" fill="${PALETTE.ink}">PONTOS DE ATENÇÃO E PENDÊNCIAS (${report.pendencies.length})</text>`,
  );
  if (visiblePendencies.length === 0) {
    parts.push(
      `<text x="${pad + 20}" y="${pendenciesStartY + 54}" font-size="12" font-weight="600" fill="${PALETTE.ok}">Nenhuma pendência em aberto — critérios comprovados ou dispensados pela revisão.</text>`,
    );
  } else {
    visiblePendencies.forEach((p, idx) => {
      const py = pendenciesStartY + 54 + idx * 26;
      const dot = p.reason === "missing_evidence" ? PALETTE.warning : PALETTE.critical;
      parts.push(
        `<circle cx="${pad + 26}" cy="${py - 4}" r="4" fill="${dot}" />`,
        `<text x="${pad + 38}" y="${py}" font-size="12" fill="${PALETTE.ink}">${escapeXml(`${truncateText(p.partyName, 28)} (${p.roleLabel}) — ${p.criterionLabel}: ${p.reasonLabel}`)}</text>`,
      );
    });
  }

  // 6. Governance & Recent Audit Trail
  parts.push(
    `<rect x="${pad}" y="${auditStartY}" width="${contentWidth}" height="${auditHeight}" rx="14" fill="${PALETTE.card}" stroke="${PALETTE.border}" />`,
    `<text x="${pad + 20}" y="${auditStartY + 28}" font-size="13" font-weight="800" fill="${PALETTE.ink}">GOVERNANÇA &amp; TRILHA DE AUDITORIA (${report.auditTimeline.length})</text>`,
  );
  if (visibleAudit.length === 0) {
    parts.push(
      `<text x="${pad + 20}" y="${auditStartY + 54}" font-size="12" fill="${PALETTE.inkSoft}">Nenhum registro detalhado de revisão ou movimentação auditada até esta extração.</text>`,
    );
  } else {
    visibleAudit.forEach((ev, idx) => {
      const ey = auditStartY + 54 + idx * 28;
      const text = `${ev.timestampLabel} · ${ev.actorName} · ${ev.actionLabel} (${ev.targetLabel})${ev.details ? ` — ${ev.details}` : ""}`;
      parts.push(
        `<circle cx="${pad + 26}" cy="${ey - 4}" r="3.5" fill="${PALETTE.primary}" />`,
        `<text x="${pad + 38}" y="${ey}" font-size="11.5" fill="${PALETTE.ink}">${escapeXml(truncateText(text, 126))}</text>`,
      );
    });
  }

  // Footer
  parts.push(
    `<text x="${pad}" y="${totalHeight - 22}" font-size="11" fill="${PALETTE.inkMuted}">${escapeXml(`Suitee · Esteira Digital (${report.dealCode}) · Emitido por ${governance.generatedByName}`)}</text>`,
    `<text x="${width - pad}" y="${totalHeight - 22}" text-anchor="end" font-size="11" fill="${PALETTE.inkMuted}">${escapeXml(report.generatedAtLabel)}</text>`,
    `</svg>`,
  );

  return parts.join("\n");
}
