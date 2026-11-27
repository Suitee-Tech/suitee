/**
 * PortalDashboard — Home principal do Portal do Cliente.
 *
 * Dois layouts distintos por persona:
 *   • Lead (sem deal ativo): delegado a PortalDashboardLead
 *   • Negócio ativo (NEGOTIATION→CONTRACT): delegado a PortalDashboardDeal
 */
import { usePortalContact } from "../hooks/usePortalContact";
import { extractPortalErrorMessage } from "../lib/portalErrors";
import { useQueryClient } from "@tanstack/react-query";
import { usePortalOverview } from "../hooks/usePortalOverview";
import { portalKeys } from "../hooks/queryKeys";
import { isVisitClosed, visitPickerDefaults } from "./portalVisitPresentation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePortalAuth } from "../context/PortalAuthContext";

import { usePortalDeals } from "../context/PortalDealsContext";
import { portalService, type PortalOverviewLead } from "../services/portal.service";
import { PortalLoading, PortalError } from "../components/PortalState";
import { toast } from "sonner";
import { usePortalDealFavorites, usePortalDealProperty, usePortalDealChecklist, usePortalDealRecommendations } from "../hooks/useDealResources";
import { useToggleDealFavorite } from "../hooks/useDealMutations";
import { usePortalPersona } from "../hooks/usePortalPersona";
import { dealForLead } from "../lib/portalRelationship";
import { format } from "date-fns";
import { PortalPage } from "../shell/PortalPage";
import type { AppointmentPickerValues } from "../components/AppointmentPickerDialog";

import { PortalDashboardLead } from "./PortalDashboardLead";
import { PortalDashboardDeal } from "./PortalDashboardDeal";

/** Saudação por horário do dia */
function timeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

export function PortalDashboard() {
  const { user } = usePortalAuth();
  const { deals, activeDeal, activeDealId, isLoading, error, retry, setActiveDealId, updateDeal } = usePortalDeals();
  const propertyQuery = usePortalDealProperty(activeDeal?.id);
  const recommendationsQuery = usePortalDealRecommendations(activeDeal?.id);
  const checklistQuery = usePortalDealChecklist(activeDeal?.id);
  const activeProperty = propertyQuery.data ?? null;
  const recommendations = recommendationsQuery.data ?? [];
  const checklist = checklistQuery.data ?? [];
  const isChecklistLoading = checklistQuery.isPending;
  const isPropertyLoading = propertyQuery.isPending;
  const isRecommendationsLoading = recommendationsQuery.isPending;
  const propertyError = propertyQuery.isError && !propertyQuery.data;
  const recommendationsError = recommendationsQuery.isError && !recommendationsQuery.data;
  const queryClient = useQueryClient();
  const overviewQuery = usePortalOverview(!isLoading);
  const overview = overviewQuery.data ?? [];
  const overviewLoading = overviewQuery.isPending;
  const overviewError = overviewQuery.isError;
  const setOverview = (update: (current: PortalOverviewLead[]) => PortalOverviewLead[]) =>
    queryClient.setQueryData<PortalOverviewLead[]>(portalKeys.overview(), (current) => update(current ?? []));
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitLeadId, setVisitLeadId] = useState<string | null>(null);
  const [activeOverviewLeadId, setActiveOverviewLeadId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem("portal_active_lead_id");
    } catch {
      return null;
    }
  });
  const activeOverviewLead = useMemo(
    () => overview.find((lead) => lead.id === activeOverviewLeadId) ?? overview[0] ?? null,
    [activeOverviewLeadId, overview],
  );
  const selectOverviewLead = (leadId: string) => {
    setActiveOverviewLeadId(leadId);
    try {
      window.localStorage.setItem("portal_active_lead_id", leadId);
    } catch {}
  };
  const standaloneLeads = useMemo(
    () => overview.filter((lead) => !dealForLead(lead, deals)),
    [deals, overview],
  );
  const visitLead = useMemo(
    () => overview.find((lead) => lead.id === visitLeadId) ?? activeOverviewLead,
    [activeOverviewLead, overview, visitLeadId],
  );

  /**
   * Negócio de cada lead. Esta jornada (sem negócio ativo) é a única que mostra
   * a visita do lead, mas o `.ics` do portal é servido por NEGÓCIO.
   */
  const dealIdByLead = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of deals) {
      if (d.lead_id) map.set(d.lead_id, d.id);
      if (d.customer_id && !map.has(d.customer_id)) map.set(d.customer_id, d.id);
    }
    return map;
  }, [deals]);

  // Vocabulário do cliente por persona
  const { persona, copy } = usePortalPersona({ leadRole: activeOverviewLead?.role ?? null });
  const openVisitPicker = (lead: PortalOverviewLead) => {
    setVisitLeadId(lead.id);
    setVisitOpen(true);
  };
  const handleRequestVisit = async (values: AppointmentPickerValues) => {
    if (!visitLead) return;
    const request = {
      date: format(values.date, "yyyy-MM-dd"),
      time: values.startTime,
      end_time: values.endTime,
      note: values.note?.trim(),
    };
    try {
      const updating = Boolean(visitLead.visit_request && !isVisitClosed(visitLead.visit_request));
      if (updating) {
        await portalService.updateLeadVisit(visitLead.id, request);
      } else {
        await portalService.requestLeadVisit(visitLead.id, {
          property_id: visitLead.recommended_property_id,
          ...request,
        });
      }
      toast.success(
        updating
          ? "Novo horário solicitado. Seu corretor fará a confirmação."
          : "Visita solicitada. Seu corretor fará a confirmação.",
      );
      setOverview((prev) =>
        prev.map((lead) =>
          lead.id === visitLead.id
            ? {
                ...lead,
                visit_request: {
                  property_id: updating ? lead.visit_request?.property_id : lead.recommended_property_id,
                  ...request,
                  status: "Aguardando",
                },
              }
            : lead,
        ),
      );
      void queryClient.invalidateQueries({ queryKey: portalKeys.overview() });
    } catch (err: unknown) {
      toast.error(extractPortalErrorMessage(err, "Não foi possível solicitar esse horário."));
      throw err;
    }
  };
  const { openContact, opening: chatOpening } = usePortalContact();
  const handleOpenChat = (le: PortalOverviewLead) => openContact({ leadId: le.id });
  const [cancelLoading, setCancelLoading] = useState<string | null>(null);
  const handleCancelVisit = async (le: PortalOverviewLead) => {
    setCancelLoading(le.id);
    try {
      await portalService.cancelLeadVisit(le.id);
      toast.success("Visita cancelada.");
      setOverview((prev) => prev.map((o) => o.id === le.id ? { ...o, visit_request: { ...(o.visit_request!), status: "Cancelado" } } : o));
      void queryClient.invalidateQueries({ queryKey: portalKeys.overview() });
    } catch (err: unknown) {
      toast.error(extractPortalErrorMessage(err, "Não foi possível cancelar a visita."));
      throw err;
    } finally { setCancelLoading(null); }
  };
  const favoritesQuery = usePortalDealFavorites(activeDeal?.id);
  const toggleFavoriteMutation = useToggleDealFavorite(activeDeal?.id);
  const favoriteIds = useMemo(() => new Set(favoritesQuery.data ?? []), [favoritesQuery.data]);

  const refreshChecklist = useCallback(async (dealId: string) => {
    await queryClient.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
  }, [queryClient]);

  // NOTE: Este efeito sincroniza o checklist do TanStack Query de volta ao
  // PortalDealsContext para que outros consumers do contexto (ex.: DealDetail)
  // tenham sempre os dados mais recentes sem precisar re-buscar. É necessário
  // porque o checklist é buscado aqui via hook dedicado mas armazenado no
  // DealDTO para ser acessível globalmente no contexto.
  useEffect(() => {
    if (activeDeal?.id && checklistQuery.data && checklistQuery.data !== activeDeal.checklist) {
      updateDeal(activeDeal.id, (previous) => ({ ...previous, checklist: checklistQuery.data }));
    }
  }, [activeDeal?.id, checklistQuery.data, updateDeal]);

  const firstName = user?.firstname || user?.name?.split(" ")[0] || "";
  const greeting = timeGreeting() + (firstName ? ", " + firstName : "");

  const retryOverview = () => {
    if (activeDeal?.id) void queryClient.invalidateQueries({ queryKey: portalKeys.deal(activeDeal.id) });
  };

  const toggleFavorite = async (propertyId: string) => {
    if (!activeDeal?.id || toggleFavoriteMutation.isPending) return;
    const favorite = !favoriteIds.has(propertyId);
    try {
      await toggleFavoriteMutation.mutateAsync({ propertyId, favorite });
      toast.success(favorite ? "Imóvel salvo nos favoritos." : "Imóvel removido dos favoritos.");
    } catch {
      toast.error("Não foi possível atualizar favoritos.");
    }
  };

  if (isLoading) {
    return <PortalLoading rows={4} />;
  }

  if (error && deals.length === 0) {
    return (
      <PortalPage width="xl" className="px-5 pt-8 overflow-x-hidden">
        <h1 className="text-[24px] font-bold text-foreground tracking-tight">{greeting}</h1>
        <div className="mt-6">
          <PortalError onRetry={retry} />
        </div>
      </PortalPage>
    );
  }

  /* ─────────────────────────────────────────────────────────────────────
     PERSONA: LEAD (sem deal ativo na esteira)
  ───────────────────────────────────────────────────────────────────────*/
  if (!activeDeal) {
    return (
      <PortalDashboardLead
        greeting={greeting}
        copy={copy}
        overview={overview}
        activeOverviewLead={activeOverviewLead}
        overviewLoading={overviewLoading}
        overviewError={overviewError}
        overviewRefetch={() => void overviewQuery.refetch()}
        deals={deals}
        visitOpen={visitOpen}
        setVisitOpen={setVisitOpen}
        visitLead={visitLead}
        cancelLoading={cancelLoading}
        chatOpening={chatOpening}
        favoriteIds={favoriteIds}
        toggleFavoriteMutation={toggleFavoriteMutation}
        recommendations={recommendations}
        isRecommendationsLoading={isRecommendationsLoading}
        recommendationsError={recommendationsError}
        standaloneLeads={standaloneLeads}
        selectOverviewLead={selectOverviewLead}
        handleOpenChat={handleOpenChat}
        handleRequestVisit={handleRequestVisit}
        handleCancelVisit={handleCancelVisit}
        openVisitPicker={openVisitPicker}
        toggleFavorite={toggleFavorite}
        setActiveDealId={setActiveDealId}
        dealIdByLead={dealIdByLead}
      />
    );
  }

  /* ─────────────────────────────────────────────────────────────────────
     PERSONA: NEGÓCIO ATIVO (NEGOTIATION → CONTRACT → CONVERTED)
  ───────────────────────────────────────────────────────────────────────*/
  return (
    <PortalDashboardDeal
      greeting={greeting}
      activeDeal={activeDeal}
      copy={copy}
      persona={persona}
      deals={deals}
      activeProperty={activeProperty}
      isPropertyLoading={isPropertyLoading}
      propertyError={propertyError}
      checklist={checklist}
      isChecklistLoading={isChecklistLoading}
      recommendations={recommendations}
      isRecommendationsLoading={isRecommendationsLoading}
      recommendationsError={recommendationsError}
      favoriteIds={favoriteIds}
      toggleFavoriteMutation={toggleFavoriteMutation}
      chatOpening={chatOpening}
      cancelLoading={cancelLoading}
      overview={overview}
      activeOverviewLead={activeOverviewLead}
      overviewLoading={overviewLoading}
      handleOpenChat={handleOpenChat}
      toggleFavorite={toggleFavorite}
      setActiveDealId={setActiveDealId}
      selectOverviewLead={selectOverviewLead}
      refreshChecklist={refreshChecklist}
      activeDealId={activeDealId}
      standaloneLeads={standaloneLeads}
      hasPropertyError={propertyQuery.isError}
      hasRecommendationsError={recommendationsQuery.isError}
      hasChecklistError={checklistQuery.isError}
      onRetry={retryOverview}
    />
  );
}
