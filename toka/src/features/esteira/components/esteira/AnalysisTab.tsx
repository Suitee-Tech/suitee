import { useEffect, useMemo, useRef, useState } from "react";
import { Briefcase, CheckCircle, CheckCircle2, Clock, FileBarChart2, ShieldCheck, UserCheck } from "lucide-react";
import { NativeSelect } from "../../../../shared/ui/native-select";
import { toast } from "sonner";
import { flags } from "../../../../shared/config/flags";
import { useDealsContext } from "../../../../shared/context/DealsContext";
import { useRequestScopeGuard } from "../../../../shared/hooks/useRequestScopeGuard";
import { useAnalysisPolicy } from "../../../../shared/hooks/useAnalysisPolicy";
import { notifyApiError } from "../../../../shared/services/errorToast";
import type { DealDTO, DueDiligenceCriterionStatus } from "../../../../shared/services/deal.service";
import { dealService } from "../../../../shared/services/deal.service";
import type { AnalysisCriterion } from "../../../../shared/documents/types";
import { Badge } from "../../../../shared/ui/badge";
import { Button } from "../../../../shared/ui/button";
import { Input } from "../../../../shared/ui/input";
import { MoneyInput } from "../../../../shared/ui/money-input";
import { Textarea } from "../../../../shared/ui/textarea";
import { StatusDot, StatusPill } from "./PanelPrimitives";
import { MultiPartyAnalysis } from "./MultiPartyAnalysis";
import { AnalysisReportModal } from "./analysisReport/AnalysisReportModal";
import { buildAnalysisReportData, type AnalysisReportDealMeta } from "./analysisReport/analysisReportModel";

type EsteiraTabId = "proposta" | "partes" | "documentacao" | "analise" | "contrato" | "financeiro";

export function AnalysisTab({
  dealDetails,
  dealMeta,
  generatedBy,
  usersById,
  onGoToTab,
  onOpenParameters,
}: {
  dealDetails: DealDTO | null;
  dealMeta?: AnalysisReportDealMeta;
  generatedBy?: string;
  usersById?: Record<string, string>;
  onGoToTab?: (tab: EsteiraTabId) => void;
  onOpenParameters?: () => void;
}) {
  const { updateDueDiligence, updatePartyDueDiligence, fetchDealById } = useDealsContext();
  const analysisPolicy = useAnalysisPolicy();
  const dd = dealDetails?.due_diligence;
  const parties = dealDetails?.parties ?? [];
  const [editing, setEditing] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [scoreSerasa, setScoreSerasa] = useState(dd?.score_serasa != null ? String(dd.score_serasa) : "");
  const [cndStatus, setCndStatus] = useState(dd?.cnd_status ?? "");
  const [legalOpinion, setLegalOpinion] = useState(dd?.legal_opinion ?? "");
  const [monthlyIncome, setMonthlyIncome] = useState(
    dd?.monthly_income != null ? String(dd.monthly_income) : "",
  );
  const [status, setStatus] = useState((dd?.status ?? "PENDING").toUpperCase());
  const [saving, setSaving] = useState(false);
  const saveRequestPending = useRef(false);
  const beginScopedRequest = useRequestScopeGuard(dealDetails?.id ?? "");

  useEffect(() => {
    saveRequestPending.current = false;
    setSaving(false);
    setEditing(false);
    setReportOpen(false);
  }, [dealDetails?.id]);

  useEffect(() => {
    if (editing || saving) return;
    setScoreSerasa(dd?.score_serasa != null ? String(dd.score_serasa) : "");
    setCndStatus(dd?.cnd_status ?? "");
    setLegalOpinion(dd?.legal_opinion ?? "");
    setMonthlyIncome(dd?.monthly_income != null ? String(dd.monthly_income) : "");
    setStatus((dd?.status ?? "PENDING").toUpperCase());
  }, [dd?.cnd_status, dd?.legal_opinion, dd?.score_serasa, dd?.monthly_income, dd?.status, editing, saving]);

  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || saving) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      setScoreSerasa(dd?.score_serasa != null ? String(dd.score_serasa) : "");
      setCndStatus(dd?.cnd_status ?? "");
      setLegalOpinion(dd?.legal_opinion ?? "");
      setMonthlyIncome(dd?.monthly_income != null ? String(dd.monthly_income) : "");
      setStatus((dd?.status ?? "PENDING").toUpperCase());
      setEditing(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [dd?.cnd_status, dd?.legal_opinion, dd?.monthly_income, dd?.score_serasa, dd?.status, editing, saving]);

  const handleSaveAggregate = async () => {
    if (!dealDetails || saveRequestPending.current) return;
    const isCurrent = beginScopedRequest();
    saveRequestPending.current = true;
    setSaving(true);
    try {
      const n = scoreSerasa.trim() ? Number(scoreSerasa.trim()) : undefined;
      const income = monthlyIncome.trim() ? Number(monthlyIncome.trim()) : undefined;
      await updateDueDiligence(dealDetails.id, {
        score_serasa: Number.isFinite(n as any) ? (n as number) : undefined,
        cnd_status: cndStatus.trim() || undefined,
        legal_opinion: legalOpinion.trim() || undefined,
        monthly_income: Number.isFinite(income as any) ? (income as number) : undefined,
        status,
      });
      if (!isCurrent()) return;
      toast.success("Análise atualizada!");
      setEditing(false);
    } catch (error) {
      if (!isCurrent()) return;
      notifyApiError(error, { context: "Atualizar análise" });
    } finally {
      if (isCurrent()) {
        saveRequestPending.current = false;
        setSaving(false);
      }
    }
  };

  const handleUpdateCriterion = async (
    partyId: string,
    criterion: AnalysisCriterion,
    status: DueDiligenceCriterionStatus,
  ) => {
    if (!dealDetails) return;
    try {
      await dealService.updatePartyDueDiligenceCriterion(dealDetails.id, partyId, criterion, {
        status,
      });
      await fetchDealById?.(dealDetails.id);
      toast.success("Status do critério atualizado.");
    } catch (error) {
      notifyApiError(error, { context: "Atualizar critério da análise" });
    }
  };

  const singlePartyReport = useMemo(
    () =>
      reportOpen && dealDetails
        ? buildAnalysisReportData({
            dealDetails,
            aggregateDueDiligence: dd,
            documents: [],
            checklistItems: dealDetails.checklist ?? [],
            dealMeta,
            generatedBy,
            usersById,
            analysisPolicy,
          })
        : null,
    [analysisPolicy, dd, dealDetails, dealMeta, generatedBy, reportOpen, usersById],
  );

  if (dealDetails && flags.multiPartyUI && parties.length > 0) {
    return (
      <MultiPartyAnalysis
        dealDetails={dealDetails}
        aggregateDueDiligence={dd}
        dealMeta={dealMeta}
        generatedBy={generatedBy}
        usersById={usersById}
        onUpdatePartyDueDiligence={updatePartyDueDiligence}
        onUpdateCriterion={handleUpdateCriterion}
        onGoToTab={onGoToTab}
        onOpenParameters={onOpenParameters}
      />
    );
  }

  return (
    <div className="space-y-6">
      {dealDetails && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
          <p className="text-caption text-muted-foreground">
            Consolide a consulta de crédito, certidões e parecer em um documento executivo.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setReportOpen(true)}
            className="h-8 gap-1.5 text-xs font-semibold"
          >
            <FileBarChart2 className="h-3.5 w-3.5" />
            Exportar relatório
          </Button>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserCheck className="w-4 h-4 text-primary" aria-hidden="true" />
              <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Consulta CPF/CNPJ</h3>
            </div>
            {!editing ? (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs font-semibold"
                onClick={() => setEditing(true)}
                disabled={saving}
              >
                Editar
              </Button>
            ) : (
              <Badge variant="info" className="rounded-full px-2.5 py-0.5 text-caption font-semibold">
                Em edição
              </Badge>
            )}
          </header>

          <div className="p-5">
          {dd?.score_serasa ? (() => {
            const score = Number(dd.score_serasa);
            const tier =
              score >= 700
                ? {
                    box: "bg-status-ok-soft border-status-ok/20 text-status-ok",
                    label: "Faixa favorável",
                  }
                : score >= 400
                  ? {
                      box: "bg-status-warning-soft border-status-warning/25 text-status-warning",
                      label: "Faixa moderada",
                    }
                  : {
                      box: "bg-status-critical-soft border-status-critical/25 text-status-critical",
                      label: "Risco elevado",
                    };
            return (
              <div className={`p-4 border rounded-xl ${tier.box}`}>
                <div className="flex items-center gap-2 mb-1">
                  <CheckCircle2 className="w-5 h-5" />
                  <span className="font-bold">Score registrado (Serasa / SPC)</span>
                </div>
                <p className="text-caption">Score: {dd.score_serasa} pts · {tier.label}.</p>
              </div>
            );
          })() : (
            <div className="p-4 bg-muted border border-border rounded-xl text-center">
              <p className="text-sm text-muted-foreground">Nenhuma análise realizada.</p>
            </div>
          )}

          {editing && dealDetails && (
            <div className="space-y-3 mt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="analysis-dd-status" className="block text-xs font-semibold text-foreground/80">
                    Status
                  </label>
                  <NativeSelect
                    id="analysis-dd-status"
                    value={status}
                    disabled={saving}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="PENDING">Pendente</option>
                    <option value="APPROVED">Aprovado</option>
                    <option value="REJECTED">Reprovado</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-foreground/80">Score Serasa</div>
                  <Input
                    value={scoreSerasa}
                    onChange={(e) => setScoreSerasa(e.target.value)}
                    placeholder="Ex: 750"
                    disabled={saving}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-foreground/80">CND</div>
                <Input
                  value={cndStatus}
                  onChange={(e) => setCndStatus(e.target.value)}
                  placeholder="Ex: OK / PENDENTE"
                  disabled={saving}
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-foreground/80">Renda mensal (R$)</div>
                <MoneyInput
                  value={monthlyIncome.trim() ? Number(monthlyIncome.trim()) : undefined}
                  onChange={(v) => setMonthlyIncome(v != null ? String(v) : "")}
                  fractionDigits={0}
                  withSymbol
                  placeholder="Ex: 5000"
                  disabled={saving}
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-foreground/80">Parecer jurídico</div>
                <Textarea
                  value={legalOpinion}
                  onChange={(e) => setLegalOpinion(e.target.value)}
                  rows={3}
                  placeholder="Descreva o parecer..."
                  disabled={saving}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScoreSerasa(dd?.score_serasa != null ? String(dd.score_serasa) : "");
                    setCndStatus(dd?.cnd_status ?? "");
                    setLegalOpinion(dd?.legal_opinion ?? "");
                    setMonthlyIncome(dd?.monthly_income != null ? String(dd.monthly_income) : "");
                    setStatus((dd?.status ?? "PENDING").toUpperCase());
                    setEditing(false);
                  }}
                  disabled={saving}
                  className="h-8 px-3 text-xs font-semibold"
                >
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  className="h-8 px-3 text-xs font-semibold"
                  onClick={handleSaveAggregate}
                  loading={saving}
                  loadingText="Salvando…"
                >
                  Salvar
                </Button>
              </div>
            </div>
          )}
          </div>
        </section>

        <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Briefcase className="w-4 h-4 text-primary" aria-hidden="true" />
              <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Certidões (Despachante)</h3>
            </div>
            <StatusPill tone={dd?.cnd_status === "OK" ? "ok" : "warning"}>
              {dd?.cnd_status === "OK" ? "Concluído" : "Pendente"}
            </StatusPill>
          </header>
          <div className="p-5">
            <div className="flex items-center justify-between text-sm py-1">
              <span className="text-muted-foreground">CND Federal</span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <StatusDot tone={dd?.cnd_status === "OK" ? "ok" : "neutral"} />
                {dd?.cnd_status === "OK" ? (
                  <>
                    <CheckCircle className="w-3 h-3 text-status-ok" /> <span className="text-status-ok">Emitida</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3 h-3 text-muted-foreground" /> <span className="text-muted-foreground">Aguardando</span>
                  </>
                )}
              </span>
            </div>
          </div>
        </section>
      </div>

      <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
            <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Parecer Jurídico</h3>
          </div>
          <StatusPill tone={dd?.status === "APPROVED" ? "ok" : "pending"}>
            {dd?.status === "APPROVED" ? "Viável" : "Pendente"}
          </StatusPill>
        </header>
        <p className="px-5 py-4 text-sm text-foreground/80 leading-relaxed">{dd?.legal_opinion || "Aguardando análise jurídica..."}</p>
      </section>

      {singlePartyReport && (
        <AnalysisReportModal
          open={reportOpen}
          onOpenChange={setReportOpen}
          report={singlePartyReport}
        />
      )}
    </div>
  );
}
