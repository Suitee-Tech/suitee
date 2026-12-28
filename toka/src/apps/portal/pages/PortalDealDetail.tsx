import { useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router";
import type { DealStatus } from "../../../shared/services/deal.service";
import {
  AlertTriangle,
  ArrowLeft,
  RefreshCw,
  Search as SearchIcon,
} from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/components/ConfirmDialog";
import { usePortalBack } from "../shell/usePortalBack";
import { PortalPage } from "../shell/PortalPage";
import { PortalEmpty, PortalError, PortalLoading, PortalSection } from "../components/PortalState";
import { DealPartiesSection } from "../components/DealPartiesSection";
import { DealStageStepper } from "../components/DealStageStepper";
import { AppointmentPickerDialog } from "../components/AppointmentPickerDialog";
import { PropertyJourneyCard } from "../components/deal-detail/PropertyJourneyCard";
import { PortalGuaranteeCard } from "../components/deal-detail/PortalGuaranteeCard";
import type { PortalGuaranteeView } from "../services/portal.service";
import { DealNextActionSidebar } from "../components/deal-detail/DealNextActionSidebar";
import { DealStageTimeline } from "../components/deal-detail/DealStageTimeline";
import { formatPortalLocation } from "../lib/portalRelationship";
import { RejectProposalDialog } from "../components/deal-detail/RejectProposalDialog";
import { TONE_STYLES } from "../components/deal-detail/dealDetailStyles";
import { usePortalDealDetail } from "../hooks/usePortalDealDetail";
import {
  formatAppointmentDate,
  getChecklistProgress,
  getPortalDealNextAction,
  getPortalDealStatus,
} from "./PortalDealDetail.presentation";
import { portalCopy, resolvePortalPersona } from "../lib/portalPersona";

// ---------------------------------------------------------------------------
// PortalDealDetail — página principal
// ---------------------------------------------------------------------------

export function PortalDealDetail() {
  const goBack = usePortalBack("/portal");
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [guaranteeView, setGuaranteeView] = useState<PortalGuaranteeView | null>(null);
  const rawStageParam = (searchParams.get("etapa") || "").toUpperCase();
  const requestedStage: DealStatus | null =
    rawStageParam === "NEGOTIATION" ||
    rawStageParam === "PROPOSAL" ||
    rawStageParam === "ANALYSIS" ||
    rawStageParam === "CONTRACT" ||
    rawStageParam === "CONVERTED"
      ? (rawStageParam as DealStatus)
      : null;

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
  } = usePortalDealDetail(id, requestedStage);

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
  const cityLine = formatPortalLocation(property);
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
    parties: deal.parties,
    myPartyId: deal.my_party_id,
    dealType: deal.type,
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
        formatPortalLocation(property),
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
            canScheduleVisit={copy.visits.canSchedule}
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

            {deal.type === "RENT" && (
              <PortalGuaranteeCard
                dealId={deal.id}
                myRole={deal.my_role}
                onLoaded={setGuaranteeView}
              />
            )}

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
                guaranteeView={guaranteeView}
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
