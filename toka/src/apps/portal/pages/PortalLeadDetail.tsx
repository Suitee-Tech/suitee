/**
 * PortalLeadDetail — Detalhe de um atendimento (lead) do cliente.
 *
 * Lógica de estado extraída para usePortalLeadDetail.
 * Seções visuais extraídas para components/lead-detail/.
 */
import { Link } from "react-router";
import { Button } from "../../../shared/ui/button";
import { AppointmentPickerDialog } from "../components/AppointmentPickerDialog";
import { PortalError, PortalLoading } from "../components/PortalState";
import { LeadIdentitySection } from "../components/lead-detail/LeadIdentitySection";
import { LeadStepperSection } from "../components/lead-detail/LeadStepperSection";
import { LeadPropertySection } from "../components/lead-detail/LeadPropertySection";
import { LeadVisitSection } from "../components/lead-detail/LeadVisitSection";
import { LeadContactSection } from "../components/lead-detail/LeadContactSection";
import { LeadMatchedSection } from "../components/lead-detail/LeadMatchedSection";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { usePortalLeadDetail } from "../hooks/usePortalLeadDetail";

export function PortalLeadDetail() {
  const {
    overview,
    lead,
    deal,
    copy,
    journey,
    recommendation,
    price,
    visit,
    visitOpen,
    setVisitOpen,
    cancelLoading,
    cancelVisit,
    requestVisit,
    openContact,
    opening,
    setActiveDealId,
    isVisitClosed,
    visitPickerDefaults,
  } = usePortalLeadDetail();

  if (overview.isPending) return <PortalLoading rows={4} />;

  if (overview.isError) {
    return (
      <PortalPage className="px-5">
        <PortalPageHeader title="Atendimento" backTo="/portal/leads" />
        <div className="pt-4">
          <PortalError onRetry={() => overview.refetch()} />
        </div>
      </PortalPage>
    );
  }

  if (!lead) {
    return (
      <PortalPage className="px-5">
        <PortalPageHeader title="Atendimento" backTo="/portal/leads" />
        <div className="mt-6 rounded-2xl border border-border bg-card p-6 text-center">
          <p className="text-sm text-muted-foreground">Este atendimento não está mais disponível.</p>
          <Button asChild className="mt-4">
            <Link to="/portal/leads">Ver meus atendimentos</Link>
          </Button>
        </div>
      </PortalPage>
    );
  }

  return (
    <PortalPage className="overflow-x-hidden">
      <PortalPageHeader
        title="Atendimento"
        subtitle={lead.broker_name ? "Com " + lead.broker_name : undefined}
        backTo="/portal/leads"
      />

      <div className="space-y-4 px-5 pt-4 pb-8">
        <LeadIdentitySection lead={lead} />
        <LeadStepperSection journey={journey} />
        <LeadPropertySection lead={lead} price={price} />
        <LeadVisitSection
          lead={lead}
          dealId={deal?.id}
          visitOpen={visitOpen}
          setVisitOpen={setVisitOpen}
          cancelLoading={cancelLoading}
          cancelVisit={cancelVisit}
          visitEmptyBody={copy.visitsEmptyBody}
          visitCta={copy.propertyVisitCta ?? null}
        />
        <LeadContactSection
          lead={lead}
          dealId={deal?.id}
          opening={opening}
          openContact={openContact}
          setActiveDealId={setActiveDealId}
        />
        <LeadMatchedSection lead={lead} />
      </div>

      <AppointmentPickerDialog
        open={visitOpen}
        onOpenChange={setVisitOpen}
        onSubmit={requestVisit}
        propertyLabel={recommendation?.title}
        mode={visit && !isVisitClosed(visit) ? "reschedule" : "create"}
        defaultValues={visitPickerDefaults(visit ?? undefined)}
      />
    </PortalPage>
  );
}
