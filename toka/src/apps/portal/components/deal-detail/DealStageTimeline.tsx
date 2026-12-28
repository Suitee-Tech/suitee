import { Check, ChevronDown } from "lucide-react";
import { clsx } from "clsx";
import {
  PORTAL_DEAL_STAGES,
  formatPortalDateTime,
  getPortalAnalysisTrackingSummary,
  stageTimestamp,
} from "../../pages/PortalDealDetail.presentation";
import { StageDetails } from "./StageDetails";
import { usePortalDealDetail } from "../../hooks/usePortalDealDetail";
import type {
  PortalAppointment,
  PortalGuaranteeView,
  PortalPartyFieldsUpdateRequest,
  PortalSignatureView,
} from "../../services/portal.service";
import { getProposalAcceptanceSummary } from "../../lib/proposalAcceptance";
import { sortProposalsNewestFirst } from "../../pages/PortalDealDetail.presentation";
import type { PortalVisitCopy } from "../../lib/portalPersona";

type DealDetailReturn = ReturnType<typeof usePortalDealDetail>;
type PortalDeal = NonNullable<DealDetailReturn["deal"]>;
type PortalChecklist = DealDetailReturn["checklist"];

export interface DealStageTimelineProps {
  deal: PortalDeal;
  checklist: PortalChecklist | null;
  appointments: PortalAppointment[];
  resourceErrors: {
    checklist: boolean;
    appointments: boolean;
  };
  checklistQuery: { data: unknown };
  appointmentsQuery: { data: unknown };
  expandedStage: number | null;
  busyAppointmentId: string | null;
  chatLoadingDeal: boolean;
  isSubmittingProposal: boolean;
  signatureRealtimeNonce?: number;
  signatureView: PortalSignatureView | null;
  guaranteeView?: PortalGuaranteeView | null;
  appointmentPropertyLabel: string;
  visitsCopy: PortalVisitCopy;
  userEmail: string | undefined;
  onToggleStage: (index: number | null) => void;
  onRetry: () => void;
  onUpload: (stageKey: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
  onCreateAppointment: () => void;
  onRescheduleAppointment: (appointment: PortalAppointment) => void;
  onCancelAppointment: (appointment: PortalAppointment) => void;
  onOpenChat: () => void;
  onAcceptProposal: (proposalId: string) => Promise<void>;
  onRejectProposal: (proposalId: string) => void;
}

export function DealStageTimeline({
  deal,
  checklist,
  appointments,
  resourceErrors,
  checklistQuery,
  appointmentsQuery,
  expandedStage,
  busyAppointmentId,
  chatLoadingDeal,
  isSubmittingProposal,
  signatureRealtimeNonce,
  signatureView,
  guaranteeView,
  appointmentPropertyLabel,
  visitsCopy,
  userEmail,
  onToggleStage,
  onRetry,
  onUpload,
  onUpdatePartyFields,
  onCreateAppointment,
  onRescheduleAppointment,
  onCancelAppointment,
  onOpenChat,
  onAcceptProposal,
  onRejectProposal,
}: DealStageTimelineProps) {
  const currentIdx = PORTAL_DEAL_STAGES.findIndex((s) => s.key === deal.status);
  const analysisTracking = getPortalAnalysisTrackingSummary(deal, checklist ?? []);
  const latestProposal =
    deal.proposals && deal.proposals.length > 0
      ? sortProposalsNewestFirst(deal.proposals)[0]
      : null;
  const proposalAcceptance = getProposalAcceptanceSummary(latestProposal, deal);
  const scheduledVisitsCount = appointments.filter(
    (a) => (a.status || "").toLowerCase() !== "cancelado",
  ).length;
  const totalSigners = signatureView?.total_count ?? deal.signers?.length ?? 0;
  const signedSigners =
    signatureView?.signed_count ??
    deal.signers?.filter((s) => s.status === "SIGNED").length ??
    0;

  return (
    <div className="relative mt-6 border-t border-border pt-5">
      {PORTAL_DEAL_STAGES.map((stage, i) => {
        const isCompleted = currentIdx >= 0 && i < currentIdx;
        const isCurrent = i === currentIdx;
        const isFuture = currentIdx >= 0 && i > currentIdx;
        const isExpanded = expandedStage === i;
        const subtitle = stageTimestamp(stage.key, deal.history, deal.created_at);
        const stageState = isCurrent
          ? "Etapa atual"
          : isCompleted
            ? "Concluída"
            : isFuture
              ? "Próxima etapa"
              : "Não iniciada";
        const panelId = "portal-stage-panel-" + stage.key.toLowerCase();
        const analysisChip =
          stage.key === "ANALYSIS" && (analysisTracking.total > 0 || deal.status === "ANALYSIS")
            ? analysisTracking.rejected > 0
              ? {
                  label: `${analysisTracking.rejected} correção solicitada`,
                  className: "bg-status-critical-soft text-status-critical",
                }
              : analysisTracking.pending > 0
                ? {
                    label: `${analysisTracking.pending} pendente${analysisTracking.pending > 1 ? "s" : ""}`,
                    className: "bg-status-warning-soft text-status-warning",
                  }
                : analysisTracking.uploaded > 0
                  ? {
                      label: `${analysisTracking.uploaded} em conferência`,
                      className: "bg-status-info-soft text-status-info",
                    }
                  : analysisTracking.total > 0
                    ? {
                        label: `${analysisTracking.approved}/${analysisTracking.total} aprovado${analysisTracking.total > 1 ? "s" : ""}`,
                        className: "bg-status-ok-soft text-status-ok",
                      }
                    : null
            : null;
        const stageChip =
          analysisChip ??
          (stage.key === "NEGOTIATION" && scheduledVisitsCount > 0
            ? {
                label: `${scheduledVisitsCount} visita${scheduledVisitsCount > 1 ? "s" : ""}`,
                className: "bg-status-info-soft text-status-info",
              }
            : stage.key === "PROPOSAL" && latestProposal
              ? proposalAcceptance.allAccepted || latestProposal.status === "ACCEPTED"
                ? { label: "Aceita", className: "bg-status-ok-soft text-status-ok" }
                : latestProposal.status === "COUNTER_OFFER"
                  ? { label: "Contraproposta", className: "bg-status-warning-soft text-status-warning" }
                  : latestProposal.status === "REJECTED"
                    ? { label: "Recusada", className: "bg-status-critical-soft text-status-critical" }
                    : { label: "Aguardando aceite", className: "bg-status-warning-soft text-status-warning" }
              : stage.key === "CONTRACT"
                ? totalSigners > 0 && signedSigners >= totalSigners
                  ? { label: "Assinado", className: "bg-status-ok-soft text-status-ok" }
                  : signatureView?.has_envelope
                    ? {
                        label: `Assinatura ${signedSigners}/${totalSigners}`,
                        className: "bg-status-info-soft text-status-info",
                      }
                    : null
                : null);
        const conditionsChip =
          stage.key === "CONTRACT" && deal.type === "RENT" && guaranteeView
            ? {
                label: `Condições · ${guaranteeView.status_label || guaranteeView.label}`,
                className:
                  guaranteeView.workflow_status === "GARANTIA_ATIVA" ||
                  guaranteeView.workflow_status === "APROVADA"
                    ? "bg-status-ok-soft text-status-ok"
                    : guaranteeView.workflow_status === "RECUSADA" ||
                        guaranteeView.workflow_status === "GARANTIA_DESCOBERTA"
                      ? "bg-status-critical-soft text-status-critical"
                      : "bg-status-warning-soft text-status-warning",
              }
            : null;

        return (
          <div
            id={"portal-stage-" + stage.key.toLowerCase()}
            key={stage.key}
            className="relative flex scroll-mt-28 gap-3 sm:gap-4"
          >
            {i < PORTAL_DEAL_STAGES.length - 1 && (
              <div
                className={clsx(
                  "absolute bottom-[-4px] left-[13px] top-9 w-px",
                  isCompleted ? "bg-foreground/40" : "bg-border",
                )}
                aria-hidden="true"
              />
            )}

            <div className="relative z-10 mt-1 shrink-0 bg-card py-1" aria-hidden="true">
              {isCompleted ? (
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-foreground">
                  <Check className="h-4 w-4 text-background" strokeWidth={3} />
                </div>
              ) : isCurrent ? (
                <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-status-ok bg-card ring-4 ring-status-ok/10">
                  <div className="h-2.5 w-2.5 rounded-full bg-status-ok" />
                </div>
              ) : (
                <div className="h-7 w-7 rounded-full border-2 border-border bg-card" />
              )}
            </div>

            <div className="min-w-0 flex-1 pb-5">
              <button
                type="button"
                onClick={() => onToggleStage(isExpanded ? null : i)}
                aria-expanded={isExpanded}
                aria-controls={panelId}
                className="flex w-full items-start justify-between gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className={clsx(
                        "text-title font-bold tracking-tight",
                        isFuture ? "text-muted-foreground" : "text-foreground",
                      )}
                    >
                      {stage.label}
                    </p>
                    <span
                      className={clsx(
                        "rounded-full px-2 py-0.5 text-micro font-bold",
                        isCurrent
                          ? "bg-status-ok-soft text-status-ok"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {stageState}
                    </span>
                    {stageChip && (
                      <span
                        className={clsx(
                          "rounded-full px-2 py-0.5 text-micro font-bold",
                          stageChip.className,
                        )}
                      >
                        {stageChip.label}
                      </span>
                    )}
                    {conditionsChip && (
                      <span
                        className={clsx(
                          "rounded-full px-2 py-0.5 text-micro font-bold",
                          conditionsChip.className,
                        )}
                      >
                        {conditionsChip.label}
                      </span>
                    )}
                  </div>
                  {subtitle && (
                    <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                      Desde {subtitle}
                    </p>
                  )}
                </div>
                <ChevronDown
                  className={clsx(
                    "mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
                    isExpanded && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </button>

              {isExpanded && (
                <div id={panelId}>
                  <StageDetails
                    stageKey={stage.key}
                    deal={deal}
                    checklist={checklist ?? []}
                    appointments={appointments}
                    checklistError={resourceErrors.checklist && !checklistQuery.data}
                    appointmentsError={
                      resourceErrors.appointments && !appointmentsQuery.data
                    }
                    onRetry={onRetry}
                    onUpload={onUpload}
                    onUpdatePartyFields={onUpdatePartyFields}
                    onCreateAppointment={onCreateAppointment}
                    onRescheduleAppointment={onRescheduleAppointment}
                    onCancelAppointment={onCancelAppointment}
                    busyAppointmentId={busyAppointmentId}
                    onOpenChat={onOpenChat}
                    isChatLoading={chatLoadingDeal}
                    onAcceptProposal={onAcceptProposal}
                    onRejectProposal={onRejectProposal}
                    userEmail={userEmail}
                    isSubmittingProposal={isSubmittingProposal}
                    signatureRealtimeNonce={signatureRealtimeNonce}
                    signatureView={signatureView}
                    appointmentPropertyLabel={appointmentPropertyLabel}
                    visits={visitsCopy}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
