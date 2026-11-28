import { useParams, useNavigate } from "react-router";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Search as SearchIcon,
} from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../shared/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../../../shared/ui/dialog";
import { Textarea } from "../../../shared/ui/textarea";
import { MoneyInput } from "../../../shared/ui/money-input";
import { ConfirmDialog } from "../../../shared/components/ConfirmDialog";
import { usePortalBack } from "../shell/usePortalBack";
import { PortalPage } from "../shell/PortalPage";
import { PortalEmpty, PortalError, PortalLoading, PortalSection } from "../components/PortalState";
import { PortalAgencySiteCard } from "../components/PortalAgencySiteCard";
import { DealPartiesSection } from "../components/DealPartiesSection";
import { DealStageStepper } from "../components/DealStageStepper";
import { AppointmentPickerDialog } from "../components/AppointmentPickerDialog";
import { StageDetails } from "../components/deal-detail/StageDetails";
import { PropertyJourneyCard } from "../components/deal-detail/PropertyJourneyCard";
import { usePortalDealDetail } from "../hooks/usePortalDealDetail";
import {
  PORTAL_DEAL_STAGES,
  formatAppointmentDate,
  formatPortalDateTime,
  getChecklistProgress,
  getPortalDealNextAction,
  getPortalDealStatus,
  stageTimestamp,
  type PortalDealTone,
} from "./PortalDealDetail.presentation";
import { portalCopy, resolvePortalPersona } from "../lib/portalPersona";
import type { PortalAppointment, PortalSignatureView } from "../services/portal.service";

type DealDetailReturn = ReturnType<typeof usePortalDealDetail>;
type PortalDeal = NonNullable<DealDetailReturn["deal"]>;
type PortalChecklist = DealDetailReturn["checklist"];

const TONE_STYLES: Record<PortalDealTone, { card: string; icon: string; badge: string }> = {
  neutral: {
    card: "border-border bg-card",
    icon: "bg-muted text-muted-foreground",
    badge: "bg-muted text-muted-foreground",
  },
  info: {
    card: "border-primary/20 bg-primary-50/60",
    icon: "bg-primary-100 text-primary-700",
    badge: "bg-primary-100 text-primary-700",
  },
  warning: {
    card: "border-status-warning/25 bg-status-warning-soft/60",
    icon: "bg-status-warning-soft text-status-warning",
    badge: "bg-status-warning-soft text-status-warning",
  },
  success: {
    card: "border-status-ok/25 bg-status-ok-soft/60",
    icon: "bg-status-ok-soft text-status-ok",
    badge: "bg-status-ok-soft text-status-ok",
  },
  critical: {
    card: "border-status-critical/25 bg-status-critical-soft/60",
    icon: "bg-status-critical-soft text-status-critical",
    badge: "bg-status-critical-soft text-status-critical",
  },
};

// ---------------------------------------------------------------------------
// DealNextActionSidebar — aside fixo com próxima ação, acesso rápido e resumo
// ---------------------------------------------------------------------------

interface DealNextActionSidebarProps {
  deal: PortalDeal;
  nextAction: ReturnType<typeof getPortalDealNextAction>;
  checklistProgress: ReturnType<typeof getChecklistProgress>;
  appointments: PortalAppointment[];
  chatLoadingDeal: boolean;
  onNextAction: () => void;
  onOpenChat: () => void;
  onScrollToNegotiation: () => void;
  onOpenSchedule: () => void;
}

function DealNextActionSidebar({
  deal,
  nextAction,
  checklistProgress,
  appointments,
  chatLoadingDeal,
  onNextAction,
  onOpenChat,
  onScrollToNegotiation,
  onOpenSchedule,
}: DealNextActionSidebarProps) {
  const dealStatus = getPortalDealStatus(deal.status);

  return (
    <aside className="space-y-4 min-w-0 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1">
      {/* Card próxima ação */}
      <div className={clsx("rounded-3xl border p-5 shadow-sm", TONE_STYLES[nextAction.tone].card)}>
        <div
          className={clsx(
            "mb-4 flex h-10 w-10 items-center justify-center rounded-2xl",
            TONE_STYLES[nextAction.tone].icon,
          )}
        >
          {nextAction.tone === "warning" || nextAction.tone === "critical" ? (
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          ) : nextAction.tone === "success" ? (
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          ) : (
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <p className="text-caption font-bold uppercase tracking-wide text-muted-foreground">
          Próxima ação
        </p>
        <h2 className="mt-1 text-lg font-bold text-foreground">{nextAction.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {nextAction.description}
        </p>
        {nextAction.label && (
          <Button
            type="button"
            onClick={onNextAction}
            className="mt-5 h-11 w-full rounded-xl font-bold"
          >
            {nextAction.label}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      <PortalAgencySiteCard tenantId={deal.tenant_id} />

      {/* Acesso rápido */}
      <PortalSection title="Acesso rápido" subtitle="Resolva tudo sem sair da sua jornada">
        <div className="grid gap-2">
          <Button
            variant="outline"
            onClick={onOpenChat}
            disabled={chatLoadingDeal}
            className="h-11 justify-start rounded-xl"
          >
            {chatLoadingDeal ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageSquareText className="h-4 w-4" />
            )}
            Falar com a imobiliária
          </Button>
          <Button
            variant="outline"
            onClick={onScrollToNegotiation}
            className="h-11 justify-start rounded-xl"
          >
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            Ver agendamentos{appointments.length > 0 ? " (" + appointments.length + ")" : ""}
          </Button>
          {deal.status !== "CANCELLED" && deal.status !== "CONVERTED" && (
            <Button
              variant="outline"
              onClick={onOpenSchedule}
              className="h-11 justify-start rounded-xl"
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Solicitar visita
            </Button>
          )}
        </div>
      </PortalSection>

      {/* Resumo do processo */}
      <PortalSection title="Resumo do processo">
        <dl className="space-y-3 text-sm">
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground flex-shrink-0">Etapa atual</dt>
            <dd className="text-right font-semibold text-foreground min-w-0 truncate max-w-[60%]">
              {PORTAL_DEAL_STAGES.find((stage) => stage.key === deal.status)?.label ??
                dealStatus.label}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground flex-shrink-0">Início</dt>
            <dd className="text-right font-semibold text-foreground min-w-0 truncate max-w-[60%]">
              {formatPortalDateTime(deal.created_at) ?? "Não informado"}
            </dd>
          </div>
          {checklistProgress.total > 0 && (
            <div className="flex items-start justify-between gap-4">
              <dt className="text-muted-foreground">Documentos</dt>
              <dd className="text-right font-semibold text-foreground">
                {checklistProgress.percent}% enviados
              </dd>
            </div>
          )}
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground">Identificação</dt>
            <dd className="text-right font-semibold text-foreground">
              {deal.display_id || "#" + deal.id.slice(0, 8)}
            </dd>
          </div>
        </dl>
      </PortalSection>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// DealStageTimeline — accordion de stages da jornada
// ---------------------------------------------------------------------------

interface DealStageTimelineProps {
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
  signatureRealtimeNonce: string | null;
  signatureView: PortalSignatureView | null;
  appointmentPropertyLabel: string;
  visitsCopy: string;
  userEmail: string | undefined;
  onToggleStage: (index: number | null) => void;
  onRetry: () => void;
  onUpload: (stageKey: string, file: File) => void;
  onUpdatePartyFields: (fields: Record<string, string>) => void;
  onCreateAppointment: () => void;
  onRescheduleAppointment: (appointment: PortalAppointment) => void;
  onCancelAppointment: (appointment: PortalAppointment) => void;
  onOpenChat: () => void;
  onAcceptProposal: () => void;
  onRejectProposal: () => void;
}

function DealStageTimeline({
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
                    checklist={checklist}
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

// ---------------------------------------------------------------------------
// RejectProposalDialog — dialog recusar/contraproposta
// ---------------------------------------------------------------------------

interface RejectProposalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rejectReason: string;
  onReasonChange: (value: string) => void;
  rejectCounterValue: number | null;
  onCounterValueChange: (value: number | null) => void;
  isSubmitting: boolean;
  onConfirm: () => void;
}

function RejectProposalDialog({
  open,
  onOpenChange,
  rejectReason,
  onReasonChange,
  rejectCounterValue,
  onCounterValueChange,
  isSubmitting,
  onConfirm,
}: RejectProposalDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Recusar / Contraproposta</DialogTitle>
        </DialogHeader>
        <div className="py-4">
          <div className="mb-3">
            <label className="text-xs font-bold text-foreground/80">
              Valor da contraproposta (opcional)
            </label>
            <MoneyInput
              withSymbol
              value={rejectCounterValue ?? undefined}
              onChange={(v) => onCounterValueChange(v ?? null)}
              placeholder="R$ 0,00"
              className="mt-2 w-full h-11 rounded-xl border border-border px-3 text-sm outline-none bg-card"
            />
          </div>
          <Textarea
            placeholder="Digite o motivo ou sua contraproposta..."
            value={rejectReason}
            onChange={(e) => onReasonChange(e.target.value)}
            className="min-h-[100px]"
          />
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancelar
          </Button>
          <Button onClick={onConfirm} disabled={isSubmitting}>
            {isSubmitting ? "Enviando..." : "Enviar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// PortalDealDetail — página principal
// ---------------------------------------------------------------------------

export function PortalDealDetail() {
  const goBack = usePortalBack("/portal");
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const {
    deal,
    property,
    checklist,
    appointments,
    loading,
    resourceErrors,
    checklistQuery,
    appointmentsQuery,
    editingAppointment,
    setEditingAppointment,
    cancellingAppointment,
    setCancellingAppointment,
    busyAppointmentId,
    expandedStage,
    setExpandedStage,
    signatureRealtimeNonce,
    signatureView,
    scheduleModalOpen,
    setScheduleModalOpen,
    rejectModalOpen,
    setRejectModalOpen,
    rejectReason,
    setRejectReason,
    rejectCounterValue,
    setRejectCounterValue,
    isSubmittingProposal,
    editingAppointmentValues,
    user,
    chatLoadingDeal,
    retryLoad,
    scrollToStage,
    handleUpload,
    updateChecklistPartyFields,
    handleScheduleSubmit,
    handleCancelAppointment,
    handleAcceptProposal,
    handleRejectClick,
    handleRejectConfirm,
    handleOpenChatDeal,
  } = usePortalDealDetail(id);

  if (loading) {
    return <PortalLoading rows={5} className="mx-auto max-w-6xl sm:px-6 lg:px-8" />;
  }

  if (!deal) {
    return (
      <PortalPage width="xl" className="px-5 pt-8 sm:px-6 overflow-x-hidden">
        <Button variant="ghost" onClick={() => navigate("/portal")} className="mb-6 -ml-3 rounded-xl">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar ao início
        </Button>
        {resourceErrors.deal ? (
          <PortalError
            title="Não foi possível carregar esta jornada"
            description="Sua página continua disponível. Tente carregar novamente ou volte ao início do portal."
            onRetry={retryLoad}
          />
        ) : (
          <PortalEmpty
            icon={SearchIcon}
            title="Negócio não encontrado"
            description="Esse negócio pode ter sido encerrado ou você não tem mais acesso a ele."
            action={
              <Button variant="outline" onClick={() => navigate("/portal")}>
                Ir para o início
              </Button>
            }
          />
        )}
      </PortalPage>
    );
  }

  const displayTitle = property?.address || property?.title || "Minha transação";
  const cityLine = property
    ? [property.neighborhood, property.city, property.state].filter(Boolean).join(", ")
    : "";
  const dealStatus = getPortalDealStatus(deal.status);
  const persona = resolvePortalPersona({ role: deal.my_role, dealType: deal.type });
  const copy = portalCopy(persona);
  const nextAction = getPortalDealNextAction({
    status: deal.status,
    checklist,
    proposals: deal.proposals,
    appointments,
    signature: signatureView,
    visits: copy.visits,
  });
  const checklistProgress = getChecklistProgress(checklist);
  const partialErrorCount = [
    resourceErrors.deal,
    resourceErrors.property,
    resourceErrors.checklist,
    resourceErrors.appointments,
  ].filter(Boolean).length;

  const handleNextAction = () => {
    if (nextAction.action === "schedule") {
      setScheduleModalOpen(true);
      return;
    }
    if (nextAction.stage) scrollToStage(nextAction.stage);
  };

  const appointmentPropertyLabel = property
    ? [
        property.title,
        property.address,
        [property.neighborhood, property.city, property.state].filter(Boolean).join(", "),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <PortalPage width="wide" className="overflow-x-clip">
      <header className="sticky top-0 z-20 border-b border-border/80 bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Button
            variant="ghost"
            size="icon"
            onClick={goBack}
            aria-label="Voltar"
            title="Voltar"
            className="size-10 shrink-0 rounded-full text-muted-foreground hover:bg-muted"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Button>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-lg font-bold leading-tight tracking-tight text-foreground sm:text-xl">
                Sua jornada
              </h1>
              {deal.my_role && (
                <span className="hidden whitespace-nowrap rounded-full border border-border bg-muted px-2 py-1 text-micro font-bold text-foreground/80 sm:inline-flex">
                  {persona.label}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground sm:text-sm">{displayTitle}</p>
          </div>
          <span
            className={clsx(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-bold",
              TONE_STYLES[dealStatus.tone].badge,
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            {dealStatus.label}
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
        {partialErrorCount > 0 && (
          <div
            role="status"
            className="mb-5 flex flex-col gap-3 rounded-2xl border border-status-warning/25 bg-status-warning-soft/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Algumas informações não foram atualizadas
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Você pode continuar navegando e tentar carregar os dados novamente.
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={retryLoad}
              className="self-start bg-card sm:self-auto"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        )}

        <div className="grid items-start gap-6 overflow-x-clip lg:grid-cols-[minmax(0,1fr)_320px]">
          <DealNextActionSidebar
            deal={deal}
            nextAction={nextAction}
            checklistProgress={checklistProgress}
            appointments={appointments}
            chatLoadingDeal={chatLoadingDeal}
            onNextAction={handleNextAction}
            onOpenChat={handleOpenChatDeal}
            onScrollToNegotiation={() => scrollToStage("NEGOTIATION")}
            onOpenSchedule={() => setScheduleModalOpen(true)}
          />

          {/* Coluna principal */}
          <div className="space-y-6 min-w-0 lg:col-start-1 lg:row-start-1">
            <PropertyJourneyCard
              property={property}
              error={resourceErrors.property && !property}
              displayTitle={displayTitle}
              cityLine={cityLine}
              onRetry={retryLoad}
              onViewProperty={
                property?.id
                  ? () => {
                      const path = "/portal/imoveis/" + property.id;
                      navigate(path);
                    }
                  : undefined
              }
            />

            <PortalSection
              title="Etapas da jornada"
              subtitle="Abra cada etapa para ver detalhes, pendências e histórico"
            >
              <DealStageStepper
                status={deal.status}
                onStageClick={scrollToStage}
                className="border-0 p-0 shadow-none"
              />

              <DealStageTimeline
                deal={deal}
                checklist={checklist}
                appointments={appointments}
                resourceErrors={{
                  checklist: resourceErrors.checklist,
                  appointments: resourceErrors.appointments,
                }}
                checklistQuery={checklistQuery}
                appointmentsQuery={appointmentsQuery}
                expandedStage={expandedStage}
                busyAppointmentId={busyAppointmentId}
                chatLoadingDeal={chatLoadingDeal}
                isSubmittingProposal={isSubmittingProposal}
                signatureRealtimeNonce={signatureRealtimeNonce}
                signatureView={signatureView}
                appointmentPropertyLabel={appointmentPropertyLabel}
                visitsCopy={copy.visits}
                userEmail={user?.email}
                onToggleStage={setExpandedStage}
                onRetry={retryLoad}
                onUpload={handleUpload}
                onUpdatePartyFields={updateChecklistPartyFields}
                onCreateAppointment={() => {
                  setEditingAppointment(null);
                  setScheduleModalOpen(true);
                }}
                onRescheduleAppointment={(a) => {
                  setEditingAppointment(a);
                  setScheduleModalOpen(true);
                }}
                onCancelAppointment={setCancellingAppointment}
                onOpenChat={handleOpenChatDeal}
                onAcceptProposal={handleAcceptProposal}
                onRejectProposal={handleRejectClick}
              />
            </PortalSection>

            <DealPartiesSection
              parties={deal.parties}
              signers={deal.signers}
              myPartyId={deal.my_party_id}
              myEmail={user?.email}
              signatureSnapshot={signatureView ?? undefined}
              dealStatus={deal.status}
            />
          </div>
          {/* /Coluna principal */}
        </div>
      </div>

      <AppointmentPickerDialog
        open={scheduleModalOpen}
        onOpenChange={(open) => {
          setScheduleModalOpen(open);
          if (!open) setEditingAppointment(null);
        }}
        mode={editingAppointment ? "reschedule" : "create"}
        defaultValues={editingAppointmentValues}
        onSubmit={handleScheduleSubmit}
        propertyLabel={editingAppointment?.property || property?.title || property?.address}
      />

      <ConfirmDialog
        open={Boolean(cancellingAppointment)}
        title="Cancelar visita?"
        variant="warning"
        description={
          <>
            {cancellingAppointment?.property || property?.title}
            <br />
            {cancellingAppointment && formatAppointmentDate(cancellingAppointment.date)} ·{" "}
            {cancellingAppointment?.time}
            <br />A visita será cancelada também na agenda da imobiliária. Para mudar o horário,
            use "Alterar horário".
          </>
        }
        confirmLabel="Cancelar visita"
        cancelLabel="Manter visita"
        onCancel={() => setCancellingAppointment(null)}
        onConfirm={handleCancelAppointment}
      />

      <RejectProposalDialog
        open={rejectModalOpen}
        onOpenChange={setRejectModalOpen}
        rejectReason={rejectReason}
        onReasonChange={setRejectReason}
        rejectCounterValue={rejectCounterValue}
        onCounterValueChange={setRejectCounterValue}
        isSubmitting={isSubmittingProposal}
        onConfirm={handleRejectConfirm}
      />

      <div className="h-4" />
    </PortalPage>
  );
}
