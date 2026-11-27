import { useMemo, useState } from "react";
import { useParams } from "react-router";
import { format } from "date-fns";
import { toast } from "sonner";
import { usePortalContact } from "./usePortalContact";
import { usePortalOverview } from "./usePortalOverview";
import { usePortalDeals } from "../context/PortalDealsContext";
import { portalService } from "../services/portal.service";
import { portalCopy, resolvePortalPersona } from "../lib/portalPersona";
import {
  dealForLead,
  effectiveLeadStatus,
  leadJourney,
  leadLocationLabel,
  leadPropertyLabel,
  leadStatusLabel,
  leadStatusTone,
  nextLeadAction,
  roleLabelForLead,
} from "../lib/portalRelationship";
import { describeListingPrice, isRentListing } from "../../../shared/utils/listingPrice";
import { isVisitClosed, visitPickerDefaults } from "../pages/portalVisitPresentation";
import { extractPortalErrorMessage } from "../lib/portalErrors";
import type { AppointmentPickerValues } from "../components/AppointmentPickerDialog";

export function usePortalLeadDetail() {
  const { id = "" } = useParams();
  const overview = usePortalOverview(true);
  const { deals, setActiveDealId } = usePortalDeals();
  const { openContact, opening } = usePortalContact();
  const [visitOpen, setVisitOpen] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);

  const lead = useMemo(
    () => overview.data?.find((item) => item.id === id) ?? null,
    [id, overview.data],
  );

  const deal = lead ? dealForLead(lead, deals) : null;

  const persona = useMemo(
    () => resolvePortalPersona({ role: lead?.role ?? null, dealType: null }),
    [lead?.role],
  );
  const copy = useMemo(() => portalCopy(persona), [persona]);

  const action = lead ? nextLeadAction(lead) : null;
  const journey = lead ? leadJourney(effectiveLeadStatus(lead)) : [];
  const recommendation = lead?.recommended_property ?? null;
  const visit = lead?.visit_request ?? null;

  const price = recommendation
    ? describeListingPrice(
        isRentListing(recommendation.listing_type)
          ? recommendation.rent_price
          : recommendation.sale_price,
        recommendation.listing_type,
      )
    : null;

  const statusTone = lead
    ? (leadStatusTone(effectiveLeadStatus(lead)) as "positive" | "warning" | "neutral")
    : ("neutral" as const);

  const requestVisit = async (values: AppointmentPickerValues) => {
    if (!lead) return;
    const request = {
      date: format(values.date, "yyyy-MM-dd"),
      time: values.startTime,
      end_time: values.endTime,
      note: values.note?.trim(),
    };
    try {
      if (visit && !isVisitClosed(visit)) {
        await portalService.updateLeadVisit(lead.id, request);
      } else {
        await portalService.requestLeadVisit(lead.id, {
          property_id: lead.recommended_property_id,
          ...request,
        });
      }
      toast.success("Solicitação de visita enviada. A imobiliária fará a confirmação.");
      setVisitOpen(false);
      void overview.refetch();
    } catch (error: unknown) {
      toast.error(extractPortalErrorMessage(error, "Não foi possível solicitar a visita."));
      throw error;
    }
  };

  const cancelVisit = async () => {
    if (!lead) return;
    setCancelLoading(true);
    try {
      await portalService.cancelLeadVisit(lead.id);
      toast.success("Visita cancelada.");
      void overview.refetch();
    } catch (error: unknown) {
      toast.error(extractPortalErrorMessage(error, "Não foi possível cancelar a visita."));
    } finally {
      setCancelLoading(false);
    }
  };

  return {
    id,
    overview,
    lead,
    deal,
    copy,
    action,
    journey,
    recommendation,
    price,
    visit,
    statusTone,
    visitOpen,
    setVisitOpen,
    cancelLoading,
    cancelVisit,
    requestVisit,
    openContact,
    opening,
    setActiveDealId,
    // helpers re-exported so components don't need extra imports
    effectiveLeadStatus,
    leadStatusLabel,
    leadPropertyLabel,
    leadLocationLabel,
    roleLabelForLead,
    isVisitClosed,
    visitPickerDefaults,
  };
}
