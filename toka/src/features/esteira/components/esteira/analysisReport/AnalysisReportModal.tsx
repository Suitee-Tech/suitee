import { useState } from "react";
import {
  Check,
  Clock,
  Copy,
  Download,
  FileBarChart2,
  FileCheck2,
  FileText,
  History,
  Image as ImageIcon,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../../../shared/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../../../../shared/ui/dialog";
import { MetricValue } from "../../../../../shared/ui/metric-value";
import { saveBlobFile } from "../../../../../shared/utils/downloadFile";
import { StatusPill, type StatusTone } from "../PanelPrimitives";
import {
  buildAnalysisReportSummaryText,
  type AnalysisReportData,
  type ReportTone,
} from "./analysisReportModel";
import { buildAnalysisInfographicSvg } from "./analysisReportSvg";

function toStatusTone(tone: ReportTone): StatusTone {
  return tone;
}

function strokeClassForTone(tone: ReportTone): string {
  if (tone === "ok") return "stroke-status-ok";
  if (tone === "warning") return "stroke-status-warning";
  if (tone === "critical") return "stroke-status-critical";
  if (tone === "info") return "stroke-status-info";
  return "stroke-primary";
}

function pendencyReasonClass(reason: AnalysisReportData["pendencies"][number]["reason"]): string {
  if (reason === "missing_value" || reason === "rejected") {
    return "shrink-0 font-bold text-status-critical";
  }
  return "shrink-0 font-bold text-status-warning";
}

/** Modal de pré-visualização e exportação do relatório infográfico de análise. */
export function AnalysisReportModal({
  open,
  onOpenChange,
  report,
  refreshing = false,
  onRefreshSnapshot,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: AnalysisReportData;
  refreshing?: boolean;
  onRefreshSnapshot?: () => void;
}) {
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDash = (report.kpis.completionPct / 100) * ringCircumference;

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const { exportAnalysisReportPdf } = await import("./analysisReportPdf");
      const blob = await exportAnalysisReportPdf(report);
      saveBlobFile(`${report.fileSlug}.pdf`, blob);
      toast.success("Relatório PDF exportado.");
    } catch (error) {
      console.error("Erro ao exportar relatório PDF", error);
      toast.error("Não foi possível gerar o PDF do relatório.");
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportSvg = () => {
    try {
      const svg = buildAnalysisInfographicSvg(report);
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      saveBlobFile(`${report.fileSlug}-infografico.svg`, blob);
      toast.success("Infográfico vetorial (SVG) exportado.");
    } catch (error) {
      console.error("Erro ao exportar infográfico SVG", error);
      toast.error("Não foi possível gerar o infográfico.");
    }
  };

  const handleCopySummary = async () => {
    try {
      const summary = buildAnalysisReportSummaryText(report);
      await navigator.clipboard.writeText(summary);
      setCopiedSummary(true);
      toast.success("Resumo executivo copiado.");
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      toast.error("Não foi possível copiar o resumo.");
    }
  };

  const scoreTotal = Math.max(1, report.kpis.partiesCount);
  const checklistTotal = Math.max(1, report.checklistBreakdown.total);
  const notSolicitedPending = Math.max(
    0,
    report.checklistBreakdown.pending - report.checklistBreakdown.solicitedPending,
  );
  const governance = report.governance;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-[96vw] sm:max-w-5xl xl:max-w-6xl flex-col gap-0 overflow-hidden bg-card p-0">
        <DialogHeader className="space-y-3 border-b border-border bg-card px-5 py-4">
          <div className="min-w-0 pr-10">
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <FileBarChart2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              Relatório Consolidado de Análise &amp; Infográfico
            </DialogTitle>
            <p className="mt-1 text-caption text-muted-foreground">
              Retrato ao vivo para governança e auditoria, pronto para exportar em documento PDF padrão ou infográfico vetorial (SVG).
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-2 text-micro text-muted-foreground">
              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                <UserCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Emitido por {governance.generatedByName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {report.generatedAtLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onRefreshSnapshot && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={refreshing}
                  onClick={onRefreshSnapshot}
                  className="h-8 gap-1.5 text-xs font-semibold"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                  {refreshing ? "Atualizando…" : "Atualizar estado"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopySummary()}
                className="h-8 gap-1.5 text-xs font-bold"
              >
                {copiedSummary ? <Check className="h-3.5 w-3.5 text-status-ok" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedSummary ? "Copiado" : "Copiar resumo"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportSvg}
                className="h-8 gap-1.5 text-xs font-bold"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Exportar infográfico (SVG)
              </Button>
              <Button
                type="button"
                size="sm"
                loading={exportingPdf}
                loadingText="Gerando PDF…"
                onClick={() => void handleExportPdf()}
                className="h-8 gap-1.5 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar PDF padrão
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto bg-muted p-4 sm:p-6">
          {/* Hero Infographic Banner */}
          <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div className="flex flex-col gap-4 border-b border-border bg-primary/5 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-micro font-bold uppercase tracking-wider text-primary">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Dossiê executivo de Due Diligence · {report.dealCode}
                </div>
                <h3 className="text-lg font-bold text-foreground">{report.propertyLabel}</h3>
                <p className="text-caption text-muted-foreground">
                  {report.dealTypeLabel} · <strong className="text-foreground">{report.dealValueFormatted}</strong> · Etapa{" "}
                  <strong className="text-foreground">{report.dealStatusLabel}</strong>
                </p>
                <p className="text-micro text-muted-foreground">
                  Cliente principal: {report.clientLabel}
                  {governance.lastUpdatedLabel
                    ? ` · Última movimentação: ${governance.lastUpdatedLabel}${governance.lastUpdatedByName ? ` (${governance.lastUpdatedByName})` : ""}`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
                <StatusPill tone={toStatusTone(report.verdict.tone)}>{report.verdict.label}</StatusPill>
                <span className="text-micro text-muted-foreground">
                  Cadastro no negócio: <strong className="text-foreground">{governance.serverStatusLabel}</strong>
                </span>
              </div>
            </div>

            <div className="space-y-3 px-5 py-3">
              <p className="text-caption text-foreground">{report.verdict.summary}</p>
              <div className="grid grid-cols-2 gap-2 border-t border-border/70 pt-3 sm:grid-cols-5">
                <div className="rounded-xl bg-muted/35 px-3 py-2">
                  <p className="text-micro font-semibold text-muted-foreground">Resolvidos</p>
                  <p className="text-sm font-bold tabular-nums text-foreground">
                    {governance.resolvedCount}/{report.kpis.totalCriteria}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/35 px-3 py-2">
                  <p className="text-micro font-semibold text-muted-foreground">Aprovados revisão</p>
                  <p className="text-sm font-bold tabular-nums text-status-ok">{governance.approvedReviewCount}</p>
                </div>
                <div className="rounded-xl bg-muted/35 px-3 py-2">
                  <p className="text-micro font-semibold text-muted-foreground">Dispensados</p>
                  <p className="text-sm font-bold tabular-nums text-foreground">{governance.waivedCount}</p>
                </div>
                <div className="rounded-xl bg-muted/35 px-3 py-2">
                  <p className="text-micro font-semibold text-muted-foreground">Em análise / Abertos</p>
                  <p className="text-sm font-bold tabular-nums text-status-info">
                    {governance.inReviewCount + governance.pendingReviewCount}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/35 px-3 py-2">
                  <p className="text-micro font-semibold text-muted-foreground">Reprovados</p>
                  <p className="text-sm font-bold tabular-nums text-status-critical">{governance.rejectedCount}</p>
                </div>
              </div>
            </div>
          </section>

          {/* Readiness Gauge + 4 KPI Tiles */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm md:col-span-5">
              <svg
                viewBox="0 0 120 120"
                className="h-24 w-24 shrink-0"
                role="img"
                aria-label={`Prontidão geral de ${report.kpis.completionPct}%`}
              >
                <circle
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  fill="none"
                  className="stroke-muted"
                  strokeWidth="11"
                />
                <circle
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  fill="none"
                  className={strokeClassForTone(report.verdict.tone)}
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeDasharray={`${ringDash.toFixed(1)} ${ringCircumference.toFixed(1)}`}
                  transform="rotate(-90 60 60)"
                />
                <text
                  x="60"
                  y="65"
                  textAnchor="middle"
                  className="fill-foreground text-lg font-extrabold"
                >
                  {report.kpis.completionPct}%
                </text>
              </svg>
              <div className="min-w-0 flex-1">
                <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">
                  Prontidão da análise
                </p>
                <MetricValue value={`${report.kpis.completedCriteria}/${report.kpis.totalCriteria}`} size="md" wrapperClassName="mt-0.5" className="text-foreground" />
                <p className="text-caption text-muted-foreground">
                  critérios atendidos no momento
                </p>
                <p className="mt-1 text-micro font-medium text-muted-foreground">
                  {report.kpis.filledCriteria} obrig. atendido(s)/disp. ({report.kpis.filledPct}%)
                  {governance.waivedCount > 0 ? ` · ${governance.waivedCount} dispensado(s)` : ""}
                  {report.kpis.optionalCriteria > 0 ? ` · ${report.kpis.optionalCriteria} opcional(is)` : ""}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:col-span-7">
              <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
                <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">Partes</p>
                <MetricValue value={report.kpis.partiesCount} size="md" wrapperClassName="mt-1" className="text-foreground" />
                <p className="mt-1 text-micro text-muted-foreground">
                  {report.kpis.evidencesCount} comprovante(s) anexado(s)
                </p>
              </div>
              <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
                <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">Score médio</p>
                <MetricValue
                  value={report.kpis.averageScore !== null ? `${report.kpis.averageScore}` : "—"}
                  size="md"
                  wrapperClassName="mt-1"
                  className="text-foreground"
                />
                <p className="mt-1 text-micro text-muted-foreground">
                  {report.scoreTiers.favorable} favorável · {report.scoreTiers.risk} risco elevado
                </p>
              </div>
              <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
                <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">Checklist</p>
                <MetricValue
                  value={`${report.checklistBreakdown.approved}/${report.checklistBreakdown.total}`}
                  size="md"
                  wrapperClassName="mt-1"
                  className="text-foreground"
                />
                <p className="mt-1 text-micro text-muted-foreground">
                  {report.kpis.checklistPct}% aprovado · {report.checklistBreakdown.solicitedPending} solicitado(s)
                </p>
              </div>
              <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
                <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">Renda declarada</p>
                <MetricValue
                  value={report.kpis.totalMonthlyIncomeFormatted}
                  size="sm"
                  wrapperClassName="mt-1"
                  className="text-foreground"
                  title={report.kpis.totalMonthlyIncomeFormatted}
                />
                <p className="mt-1 text-micro text-muted-foreground">
                  {report.kpis.declaredIncomeParties} de {report.kpis.partiesCount} parte(s)
                </p>
              </div>
            </div>
          </div>

          {/* Visual Analytics Bars */}
          {report.householdCompositions.length > 0 && (
            <section className="rounded-2xl border border-primary/20 bg-primary/5 p-4 shadow-sm">
              <h4 className="text-label font-bold uppercase tracking-wide text-primary">
                Composição do núcleo familiar (locação)
              </h4>
              <div
                className={`mt-2 grid grid-cols-1 gap-2 ${
                  report.householdCompositions.length > 1 ? "sm:grid-cols-2" : ""
                }`}
              >
                {report.householdCompositions.map((group) => (
                  <div key={group.principalId} className="rounded-xl border border-primary/15 bg-card px-3.5 py-2.5 text-caption">
                    <p className="font-semibold text-foreground">{group.memberNames.join(" + ")}</p>
                    <p className="mt-0.5 text-muted-foreground">
                      Renda composta:{" "}
                      <strong className="text-foreground">
                        {group.combinedIncome > 0
                          ? group.combinedIncome.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
                          : "Não informada"}
                      </strong>
                      {group.rentCommitmentPct !== null ? ` (${group.rentCommitmentPct}% do aluguel)` : ""}
                      {group.averageScore !== null ? ` · Score médio: ${group.averageScore} pts` : ""}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h4 className="text-label font-bold uppercase tracking-wide text-foreground">
                Prontidão por dimensão
              </h4>
              <div className="mt-3 space-y-3">
                {report.dimensionReadiness.map((dim) => {
                  const filledWidth = dim.totalParties > 0 ? Math.round((dim.filledCount / dim.totalParties) * 100) : 0;
                  return (
                    <div key={dim.criterion}>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
                        <span className="font-semibold text-foreground">{dim.label}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {dim.totalParties > 0
                            ? `${dim.completedCount}/${dim.totalParties} atendidos (${dim.completionPct}%)`
                            : "Opcional (não exigido)"}
                        </span>
                      </div>
                      <div className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted">
                        <span
                          className="absolute inset-y-0 left-0 block bg-status-info/45"
                          style={{ width: `${filledWidth}%` }}
                        />
                        <span
                          className="relative block h-full bg-status-ok"
                          style={{ width: `${dim.totalParties > 0 ? dim.completionPct : 0}%` }}
                        />
                      </div>
                      <p className="mt-1 text-micro text-muted-foreground">
                        {dim.evidencedCount} c/ anexo · {dim.approvedReviewCount} aprov.
                        {dim.waivedCount > 0 ? ` · ${dim.waivedCount} disp.` : ""}
                        {dim.rejectedCount > 0 ? ` · ${dim.rejectedCount} reprov.` : ""}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div>
                <h4 className="text-label font-bold uppercase tracking-wide text-foreground">
                  Distribuição de crédito &amp; documentação
                </h4>
                <p className="mt-2 text-caption font-semibold text-muted-foreground">
                  Faixas de Score ({report.kpis.partiesCount} partes)
                </p>
                <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block bg-status-ok"
                    style={{ width: `${(report.scoreTiers.favorable / scoreTotal) * 100}%` }}
                  />
                  <span
                    className="block bg-status-warning"
                    style={{ width: `${(report.scoreTiers.moderate / scoreTotal) * 100}%` }}
                  />
                  <span
                    className="block bg-status-critical"
                    style={{ width: `${(report.scoreTiers.risk / scoreTotal) * 100}%` }}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-3 text-micro text-muted-foreground">
                  <span>Favorável: {report.scoreTiers.favorable}</span>
                  <span>Moderado: {report.scoreTiers.moderate}</span>
                  <span>Risco elevado: {report.scoreTiers.risk}</span>
                  <span>Sem score: {report.scoreTiers.missing}</span>
                </div>
              </div>

              <div className="border-t border-border pt-3">
                <p className="text-caption font-semibold text-muted-foreground">
                  Checklist Documental ({report.checklistBreakdown.total} itens)
                </p>
                <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block bg-status-ok"
                    style={{ width: `${(report.checklistBreakdown.approved / checklistTotal) * 100}%` }}
                  />
                  <span
                    className="block bg-status-info"
                    style={{ width: `${(report.checklistBreakdown.uploaded / checklistTotal) * 100}%` }}
                  />
                  <span
                    className="block bg-status-warning"
                    style={{ width: `${(report.checklistBreakdown.pending / checklistTotal) * 100}%` }}
                  />
                  <span
                    className="block bg-status-critical"
                    style={{ width: `${(report.checklistBreakdown.rejected / checklistTotal) * 100}%` }}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-3 text-micro text-muted-foreground">
                  <span>Aprovados: {report.checklistBreakdown.approved}</span>
                  <span>Em análise: {report.checklistBreakdown.uploaded}</span>
                  <span>Solicitados: {report.checklistBreakdown.solicitedPending}</span>
                  <span>A solicitar: {notSolicitedPending}</span>
                  <span>Recusados: {report.checklistBreakdown.rejected}</span>
                </div>
              </div>
            </section>
          </div>

          {/* Party Dossiers */}
          <section className="space-y-3">
            <h4 className="text-label font-bold uppercase tracking-wide text-foreground">
              Dossiê consolidado das partes ({report.parties.length})
            </h4>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {report.parties.map((party) => (
                <article key={party.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h5 className="truncate text-sm font-bold text-foreground">{party.name}</h5>
                      <p className="text-micro text-muted-foreground">
                        {party.roleLabel} · Doc: {party.documentFormatted} · {party.completedCount}/
                        {party.criteria.length} atendidos
                      </p>
                      {party.lastUpdatedAtLabel && (
                        <p className="mt-0.5 text-micro text-muted-foreground">
                          Última revisão/atualização: {party.lastUpdatedAtLabel}
                          {party.lastUpdatedByName ? ` · Por ${party.lastUpdatedByName}` : ""}
                        </p>
                      )}
                    </div>
                    <StatusPill tone={toStatusTone(party.overallTone)}>{party.overallStatusLabel}</StatusPill>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {party.criteria.map((c) => (
                      <div key={c.criterion} className="rounded-xl border border-border/80 bg-muted/30 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-micro font-bold uppercase text-muted-foreground">{c.label}</span>
                          <StatusPill tone={toStatusTone(c.tone)}>{c.reviewStatusLabel}</StatusPill>
                        </div>
                        <p className="mt-1.5 text-xs font-bold text-foreground break-words">{c.displayValue}</p>
                        <p className="mt-0.5 text-micro text-muted-foreground">
                          {c.insight ? `${c.insight} · ` : ""}
                          {c.evidenceCount} comprovante(s)
                        </p>

                        {(c.reviewedByName || c.reviewedAtLabel) && (
                          <p className="mt-1.5 border-t border-border/60 pt-1.5 text-micro text-muted-foreground">
                            Revisão:{" "}
                            <strong className="font-semibold text-foreground">
                              {c.reviewedByName ?? "Operador"}
                            </strong>
                            {c.reviewedAtLabel ? ` · ${c.reviewedAtLabel}` : ""}
                          </p>
                        )}

                        {c.reviewNotes && (
                          <p className="mt-1 text-micro italic text-muted-foreground">Obs.: {c.reviewNotes}</p>
                        )}

                        {c.evidences.length > 0 && (
                          <ul className="mt-1.5 space-y-1 border-t border-border/60 pt-1.5">
                            {c.evidences.slice(0, 2).map((ev) => (
                              <li key={ev.id} className="text-micro text-muted-foreground">
                                <span className="font-medium text-foreground">{ev.name}</span>
                                {(ev.uploadedByName || ev.uploadedAtLabel) && (
                                  <span>
                                    {" "}
                                    — {ev.uploadedByName ?? "Anexo"}
                                    {ev.uploadedAtLabel ? ` em ${ev.uploadedAtLabel}` : ""}
                                  </span>
                                )}
                              </li>
                            ))}
                            {c.evidences.length > 2 && (
                              <li className="text-micro text-muted-foreground">
                                +{c.evidences.length - 2} outro(s) comprovante(s)
                              </li>
                            )}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Checklist Detail & Governance State */}
          {report.checklistItems.length > 0 && (
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-label font-bold uppercase tracking-wide text-foreground">
                  <FileCheck2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Checklist documental — estado do momento ({report.checklistItems.length})
                </h4>
                <span className="text-micro text-muted-foreground">
                  {report.checklistBreakdown.requiredApproved}/{report.checklistBreakdown.required} obrigatório(s) aprovado(s)
                </span>
              </div>
              <div className="mt-3 divide-y divide-border/70 rounded-xl border border-border/70">
                {report.checklistItems.map((item) => {
                  const metaParts = [
                    item.partyName,
                    item.required ? "Obrigatório" : "Opcional",
                    item.solicitedAtLabel ? `Solicitado em ${item.solicitedAtLabel}` : null,
                    item.uploadedAtLabel
                      ? `Enviado${item.uploadedByName ? ` por ${item.uploadedByName}` : ""} em ${item.uploadedAtLabel}`
                      : null,
                    item.reviewedAtLabel
                      ? `Validado${item.validatorName ? ` por ${item.validatorName}` : ""} em ${item.reviewedAtLabel}`
                      : null,
                  ].filter(Boolean);
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-caption font-semibold text-foreground">{item.name}</p>
                        <p className="text-micro text-muted-foreground">{metaParts.join(" · ")}</p>
                      </div>
                      <div className="shrink-0">
                        <StatusPill tone={toStatusTone(item.tone)}>{item.statusLabel}</StatusPill>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Pendencies & General Supporting Documents */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h4 className="text-label font-bold uppercase tracking-wide text-foreground">
                Pendências em aberto ({report.pendencies.length})
              </h4>
              {report.pendencies.length === 0 ? (
                <p className="mt-2 text-xs font-semibold text-status-ok">
                  Nenhuma pendência em aberto. Todos os critérios foram comprovados ou dispensados pela revisão.
                </p>
              ) : (
                <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                  {report.pendencies.map((p) => (
                    <li
                      key={`${p.partyId}:${p.criterion}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-caption"
                    >
                      <span className="min-w-0 truncate text-foreground">
                        <strong>{p.partyName}</strong> · {p.criterionLabel}
                      </span>
                      <span className={pendencyReasonClass(p.reason)}>{p.reasonLabel}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h4 className="text-label font-bold uppercase tracking-wide text-foreground">
                Documentos de apoio ({report.generalDocuments.length})
              </h4>
              {report.generalDocuments.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">Nenhum documento geral de apoio anexado.</p>
              ) : (
                <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                  {report.generalDocuments.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-caption"
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-foreground">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate font-medium">{doc.name}</span>
                        </span>
                        {(doc.uploadedByName || doc.uploadedAtLabel) && (
                          <span className="block pl-5 text-micro text-muted-foreground">
                            {doc.uploadedByName ?? "Operador"}
                            {doc.uploadedAtLabel ? ` · ${doc.uploadedAtLabel}` : ""}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-micro text-muted-foreground">{doc.statusLabel}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Governance & Audit Trail */}
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h4 className="flex items-center gap-1.5 text-label font-bold uppercase tracking-wide text-foreground">
              <History className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Governança &amp; Trilha de Auditoria ({report.auditTimeline.length})
            </h4>
            {report.auditTimeline.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Nenhum evento detalhado de revisão, anexo ou validação registrado até o momento desta extração.
              </p>
            ) : (
              <ul className="mt-3 max-h-60 divide-y divide-border/70 overflow-y-auto rounded-xl border border-border/70">
                {report.auditTimeline.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-caption text-foreground">
                        <strong>{ev.actionLabel}</strong> · {ev.targetLabel}
                      </p>
                      {ev.details && <p className="text-micro text-muted-foreground">{ev.details}</p>}
                    </div>
                    <div className="shrink-0 text-micro text-muted-foreground sm:text-right">
                      <span className="font-semibold text-foreground">{ev.actorName}</span>
                      <span> · {ev.timestampLabel}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
