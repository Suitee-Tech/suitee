import { useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { format as formatDate } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { usePortalOverview } from "./usePortalOverview";
import { usePortalDeals } from "../context/PortalDealsContext";
import { usePortalPersona } from "./usePortalPersona";
import { usePortalContact } from "./usePortalContact";
import { portalService, type PortalLead, type PortalPropertySummary } from "../services/portal.service";
import { portalKeys } from "./queryKeys";
import { isVisitClosed, visitPickerDefaults } from "../pages/portalVisitPresentation";
import { matchedToPropertyView, summaryToPropertyView } from "../pages/portalPropertyPresentation";
import { notifyApiError } from "../../../shared/services/errorToast";
import type { AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { BedDouble, Sparkles, Bath, Car, Ruler } from "lucide-react";
import { formatArea } from "../pages/portalPropertyPresentation";

// ─── Shared types ──────────────────────────────────────────────────────────

export type PortalPropertyView = {
  id?: string;
  title?: string;
  address?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  price?: number;
  listing_type?: string;
  image_url?: string;
  bedrooms?: number;
  suites?: number;
  bathrooms?: number;
  parking_spaces?: number;
  total_area_m2?: number;
  usable_area_m2?: number;
  amenities?: string[];
  description?: string;
  images?: { url: string; description?: string }[];
};

type PortalImovelDetailState = {
  property?: PortalPropertyView & Record<string, unknown>;
  leadId?: string;
  dealId?: string;
  tenantId?: string;
} | null;

// ─── Hook ──────────────────────────────────────────────────────────────────

export function usePortalImovelDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const overviewQuery = usePortalOverview();
  const { activeDeal } = usePortalDeals();
  const [visitOpen, setVisitOpen] = useState(false);
  const { openContact, opening: chatLoading } = usePortalContact();

  // Resolve property from navigation state (three possible sources)
  const navigationProperty = (() => {
    const state = location.state as PortalImovelDetailState;
    const property = state?.property;
    if (!property || (property.id && property.id !== id)) return null;
    if (property.images?.length || property.image_url) return property;
    if ((property.media as { images?: unknown[] } | undefined)?.images?.length) {
      return summaryToPropertyView(property as unknown as Parameters<typeof summaryToPropertyView>[0]);
    }
    if ((property.media_images as unknown[])?.length || property.thumbnail_url) {
      return matchedToPropertyView(
        property as unknown as Parameters<typeof matchedToPropertyView>[0],
        property.score as number | undefined,
      );
    }
    return property;
  })();

  const dealId =
    (location.state as PortalImovelDetailState)?.dealId || activeDeal?.id || null;
  const stateLeadId = (location.state as PortalImovelDetailState)?.leadId;
  const stateTenantId = (location.state as PortalImovelDetailState)?.tenantId;

  const overviewTenantId = overviewQuery.data?.find((lead) => {
    if (lead.recommended_property?.id === id) return true;
    return (lead.matched_properties ?? []).some((match) => match.property?.id === id);
  })?.tenant_id;

  const siteTenantId =
    (activeDeal as { tenant_id?: string } | null)?.tenant_id ||
    stateTenantId ||
    overviewTenantId;

  const dealPropertyQuery = useQuery({
    queryKey: portalKeys.detailProperty(id ?? ""),
    enabled: Boolean(dealId && id && !navigationProperty),
    queryFn: async () => {
      if (dealId) {
        try {
          const dealProperty = await portalService.getDealProperty(dealId);
          if (dealProperty && (dealProperty as { id?: string }).id === id) return dealProperty;
        } catch {
          // no deal property — fall through to suggestions search
        }
      }
      const properties = await portalService.searchProperties(dealId!, {});
      return properties.find((property) => property.id === id) ?? null;
    },
  });

  const lead =
    overviewQuery.data?.find(
      (item) =>
        item.recommended_property_id === id ||
        item.matched_properties?.some((match) => match.property.id === id),
    ) ?? null;

  const { copy } = usePortalPersona({ leadRole: lead?.role ?? null });

  const recMatch = useMemo(
    () => (lead?.matched_properties || []).find((m) => m.property.id === id),
    [lead, id],
  );

  const recommendedView =
    lead?.recommended_property_id === id && lead?.recommended_property
      ? matchedToPropertyView(lead.recommended_property, lead.recommended_property.score ?? 100)
      : undefined;
  const matchedView = recMatch?.property
    ? matchedToPropertyView(recMatch.property, recMatch.score)
    : undefined;

  const dealView = dealPropertyQuery.data ?? undefined;
  const rec = navigationProperty || dealView || recommendedView || matchedView;
  const property = rec as PortalPropertyView | undefined;

  const leadForActions =
    lead ?? (stateLeadId ? ({ id: stateLeadId } satisfies Pick<PortalLead, "id">) : null);
  const currentVisit = lead?.visit_request;
  const activeVisit =
    currentVisit?.property_id === id && !isVisitClosed(currentVisit)
      ? currentVisit
      : undefined;

  const awaitingDealSearch =
    Boolean(dealId && id) && !navigationProperty && dealPropertyQuery.isPending;
  const loading =
    !navigationProperty && !rec && (overviewQuery.isPending || awaitingDealSearch);
  const loadFailed = overviewQuery.isError || dealPropertyQuery.isError;
  const error =
    !rec && loadFailed && !awaitingDealSearch
      ? "Não foi possível carregar este imóvel."
      : null;

  // Property specs for the grid
  const specs = [
    property?.bedrooms
      ? { icon: BedDouble, value: String(property.bedrooms), label: property.bedrooms === 1 ? "quarto" : "quartos" }
      : null,
    property?.suites
      ? { icon: Sparkles, value: String(property.suites), label: property.suites === 1 ? "suíte" : "suítes" }
      : null,
    property?.bathrooms
      ? { icon: Bath, value: String(property.bathrooms), label: property.bathrooms === 1 ? "banheiro" : "banheiros" }
      : null,
    property?.parking_spaces
      ? { icon: Car, value: String(property.parking_spaces), label: property.parking_spaces === 1 ? "vaga" : "vagas" }
      : null,
    property?.total_area_m2
      ? { icon: Ruler, value: formatArea(property.total_area_m2) + " m²", label: "área total" }
      : null,
    property?.usable_area_m2 && property.usable_area_m2 !== property.total_area_m2
      ? { icon: Ruler, value: formatArea(property.usable_area_m2) + " m²", label: "área útil" }
      : null,
  ].filter((spec): spec is { icon: typeof BedDouble; value: string; label: string } => spec !== null);

  // Handlers
  const handleScheduleVisit = async (values: AppointmentPickerValues) => {
    if (!leadForActions) throw new Error("Oportunidade não encontrada.");
    try {
      const request = {
        date: formatDate(values.date, "yyyy-MM-dd"),
        time: values.startTime,
        end_time: values.endTime,
        note: values.note?.trim(),
      };
      if (activeVisit) {
        await portalService.updateLeadVisit(leadForActions.id, request);
      } else {
        await portalService.requestLeadVisit(leadForActions.id, { property_id: id, ...request });
      }
      toast.success(
        activeVisit
          ? "Novo horário solicitado. Seu corretor fará a confirmação."
          : "Visita solicitada! Seu corretor confirmará o horário.",
      );
      void overviewQuery.refetch();
    } catch (err: unknown) {
      notifyApiError(err, { context: "Solicitar visita" });
      throw err;
    }
  };

  const handleOpenChat = () => openContact({ leadId: leadForActions?.id });

  const handleRetry = () => {
    void overviewQuery.refetch();
    void dealPropertyQuery.refetch();
  };

  return {
    id,
    navigate,
    property,
    rec,
    lead,
    recMatch,
    activeVisit,
    copy,
    visitOpen,
    setVisitOpen,
    visitPickerDefaults,
    chatLoading,
    specs,
    siteTenantId,
    loading,
    error,
    handleScheduleVisit,
    handleOpenChat,
    handleRetry,
  };
}

export type UsePortalImovelDetailReturn = ReturnType<typeof usePortalImovelDetail>;
