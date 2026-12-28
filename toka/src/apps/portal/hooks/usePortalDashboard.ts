/**
 * usePortalDashboard — lógica de estado e orquestração do dashboard principal do portal.
 *
 * Extrai de PortalDashboard.tsx:
 *  - Queries de deals, property, checklist, recommendations, overview, favorites
 *  - Estados locais: visitOpen, visitLeadId, activeOverviewLeadId, cancelLoading
 *  - useMemos: activeOverviewLead, standaloneLeads, visitLead, dealIdByLead, favoriteIds
 *  - Handlers: selectOverviewLead, openVisitPicker, handleRequestVisit, handleOpenChat,
 *              handleCancelVisit, toggleFavorite, refreshChecklist, retryOverview
 *  - Derivações: greeting, firstName
 *  - Efeito de sincronização do checklist para o PortalDealsContext
 *
 * Wave XXV: 294L → componente puramente presentacional/orquestrador de sub-páginas.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format } from "date-fns";
import { usePortalAuth } from "../context/PortalAuthContext";
import { usePortalDeals } from "../context/PortalDealsContext";
import { usePortalOverview } from "./usePortalOverview";
import { usePortalContact } from "./usePortalContact";
import { usePortalPersona } from "./usePortalPersona";
import { usePortalDealFavorites, usePortalDealProperty, usePortalDealChecklist, usePortalDealRecommendations } from "./useDealResources";
import { useToggleDealFavorite } from "./useDealMutations";
import { portalKeys } from "./queryKeys";
import { portalService, type PortalOverviewLead } from "../services/portal.service";
import { dealForLead } from "../lib/portalRelationship";
import { isVisitClosed, visitPickerDefaults } from "../pages/portalVisitPresentation";
import { extractPortalErrorMessage } from "../lib/portalErrors";
import type { AppointmentPickerValues } from "../components/AppointmentPickerDialog";

export { visitPickerDefaults };

/** Saudação por horário do dia */
function timeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

export interface UsePortalDashboardReturn {
  // Auth
  greeting: string;
  // Deals
  deals: ReturnType<typeof usePortalDeals>["deals"];
  activeDeal: ReturnType<typeof usePortalDeals>["activeDeal"];
  activeDealId: ReturnType<typeof usePortalDeals>["activeDealId"];
  isLoading: boolean;
  error: ReturnType<typeof usePortalDeals>["error"];
  retry: ReturnType<typeof usePortalDeals>["retry"];
  setActiveDealId: ReturnType<typeof usePortalDeals>["setActiveDealId"];
  // Property, checklist, recommendations
  activeProperty: ReturnType<typeof usePortalDealProperty>["data"] | null;
  checklist: NonNullable<ReturnType<typeof usePortalDealChecklist>["data"]>;
  recommendations: NonNullable<ReturnType<typeof usePortalDealRecommendations>["data"]>;
  isChecklistLoading: boolean;
  isPropertyLoading: boolean;
  isRecommendationsLoading: boolean;
  propertyError: boolean;
  recommendationsError: boolean;
  hasPropertyError: boolean;
  hasRecommendationsError: boolean;
  hasChecklistError: boolean;
  // Overview (leads)
  overview: PortalOverviewLead[];
  overviewLoading: boolean;
  overviewError: boolean;
  activeOverviewLead: PortalOverviewLead | null;
  standaloneLeads: PortalOverviewLead[];
  visitLead: PortalOverviewLead | null;
  dealIdByLead: Map<string, string>;
  // Persona & copy
  persona: ReturnType<typeof usePortalPersona>["persona"];
  copy: ReturnType<typeof usePortalPersona>["copy"];
  // Visita
  visitOpen: boolean;
  setVisitOpen: (open: boolean) => void;
  cancelLoading: string | null;
  // Favoritos
  favoriteIds: Set<string>;
  toggleFavoriteMutation: ReturnType<typeof useToggleDealFavorite>;
  // Chat
  chatOpening: boolean;
  // Handlers
  selectOverviewLead: (leadId: string) => void;
  openVisitPicker: (lead: PortalOverviewLead) => void;
  handleRequestVisit: (values: AppointmentPickerValues) => Promise<void>;
  handleOpenChat: (lead: PortalOverviewLead) => void;
  handleCancelVisit: (lead: PortalOverviewLead) => Promise<void>;
  toggleFavorite: (propertyId: string) => Promise<void>;
  refreshChecklist: (dealId: string) => Promise<void>;
  retryOverview: () => void;
  overviewRefetch: () => void;
}

export function usePortalDashboard(): UsePortalDashboardReturn {
  const { user } = usePortalAuth();
  const { deals, activeDeal, activeDealId, isLoading, error, retry, setActiveDealId, updateDeal } = usePortalDeals();
  const propertyQuery = usePortalDealProperty(activeDeal?.id);
  const recommendationsQuery = usePortalDealRecommendations(activeDeal?.id);
  const checklistQuery = usePortalDealChecklist(activeDeal?.id);
  const queryClient = useQueryClient();
  const overviewQuery = usePortalOverview(!isLoading);

  // ── Derivações de queries ───────────────────────────────────────────────
  const activeProperty = propertyQuery.data ?? null;
  const recommendations = recommendationsQuery.data ?? [];
  const checklist = checklistQuery.data ?? [];
  const isChecklistLoading = checklistQuery.isPending;
  const isPropertyLoading = propertyQuery.isPending;
  const isRecommendationsLoading = recommendationsQuery.isPending;
  const propertyError = propertyQuery.isError && !propertyQuery.data;
  const recommendationsError = recommendationsQuery.isError && !recommendationsQuery.data;
  const overview = useMemo(() => overviewQuery.data ?? [], [overviewQuery.data]);
  const overviewLoading = overviewQuery.isPending;
  const overviewError = overviewQuery.isError;

  // ── Mutation de cache do overview ───────────────────────────────────────
  const setOverview = (update: (current: PortalOverviewLead[]) => PortalOverviewLead[]) =>
    queryClient.setQueryData<PortalOverviewLead[]>(portalKeys.overview(), (current) =>
      update(current ?? []),
    );

  const activeLeadStorageKey = user?.id ? `portal_active_lead_id:${user.id}` : null;

  // ── Estados locais ──────────────────────────────────────────────────────
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitLeadId, setVisitLeadId] = useState<string | null>(null);
  const [activeOverviewLeadId, setActiveOverviewLeadId] = useState<string | null>(() => {
    if (typeof window === "undefined" || !activeLeadStorageKey) return null;
    try {
      return window.localStorage.getItem(activeLeadStorageKey);
    } catch {
      return null;
    }
  });
  const [cancelLoading, setCancelLoading] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !activeLeadStorageKey) {
      setActiveOverviewLeadId(null);
      return;
    }
    try {
      setActiveOverviewLeadId(window.localStorage.getItem(activeLeadStorageKey));
    } catch {
      setActiveOverviewLeadId(null);
    }
  }, [activeLeadStorageKey]);

  // ── useMemos ────────────────────────────────────────────────────────────
  const activeOverviewLead = useMemo(
    () => overview.find((lead) => lead.id === activeOverviewLeadId) ?? overview[0] ?? null,
    [activeOverviewLeadId, overview],
  );

  const standaloneLeads = useMemo(
    () => overview.filter((lead) => !dealForLead(lead, deals)),
    [deals, overview],
  );

  const visitLead = useMemo(
    () => overview.find((lead) => lead.id === visitLeadId) ?? activeOverviewLead,
    [activeOverviewLead, overview, visitLeadId],
  );

  const dealIdByLead = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of deals) {
      if (d.lead_id) map.set(d.lead_id, d.id);
      if (d.customer_id && !map.has(d.customer_id)) map.set(d.customer_id, d.id);
    }
    return map;
  }, [deals]);

  // ── Persona e copy ──────────────────────────────────────────────────────
  const { persona, copy } = usePortalPersona({ leadRole: activeOverviewLead?.role ?? null });

  // ── Favoritos ───────────────────────────────────────────────────────────
  const favoritesQuery = usePortalDealFavorites(activeDeal?.id);
  const toggleFavoriteMutation = useToggleDealFavorite(activeDeal?.id);
  const favoriteIds = useMemo(() => new Set(favoritesQuery.data ?? []), [favoritesQuery.data]);

  // ── Chat ────────────────────────────────────────────────────────────────
  const { openContact, opening: chatOpening } = usePortalContact();

  // ── Efeito: sincronizar checklist para o PortalDealsContext ─────────────
  // O checklist é buscado aqui via hook dedicado mas armazenado no DealDTO
  // para ser acessível globalmente no contexto sem re-buscar.
  useEffect(() => {
    if (activeDeal?.id && checklistQuery.data && checklistQuery.data !== activeDeal.checklist) {
      updateDeal(activeDeal.id, (previous) => ({ ...previous, checklist: checklistQuery.data }));
    }
  }, [activeDeal?.id, activeDeal?.checklist, checklistQuery.data, updateDeal]);

  // ── Derivações de texto ─────────────────────────────────────────────────
  const firstName = user?.firstname || user?.name?.split(" ")[0] || "";
  const greeting = timeGreeting() + (firstName ? ", " + firstName : "");

  // ── useCallback ─────────────────────────────────────────────────────────
  const refreshChecklist = useCallback(async (dealId: string) => {
    await queryClient.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
  }, [queryClient]);

  // ── Handlers ────────────────────────────────────────────────────────────
  const selectOverviewLead = (leadId: string): void => {
    setActiveOverviewLeadId(leadId);
    if (!activeLeadStorageKey) return;
    try {
      window.localStorage.setItem(activeLeadStorageKey, leadId);
    } catch {}
  };

  const openVisitPicker = (lead: PortalOverviewLead): void => {
    setVisitLeadId(lead.id);
    setVisitOpen(true);
  };

  const handleRequestVisit = async (values: AppointmentPickerValues): Promise<void> => {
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

  const handleOpenChat = (le: PortalOverviewLead): void => {
    void openContact({ leadId: le.id });
  };

  const handleCancelVisit = async (le: PortalOverviewLead): Promise<void> => {
    setCancelLoading(le.id);
    try {
      await portalService.cancelLeadVisit(le.id);
      toast.success("Visita cancelada.");
      setOverview((prev) =>
        prev.map((o) =>
          o.id === le.id ? { ...o, visit_request: { ...(o.visit_request!), status: "Cancelado" } } : o,
        ),
      );
      void queryClient.invalidateQueries({ queryKey: portalKeys.overview() });
    } catch (err: unknown) {
      toast.error(extractPortalErrorMessage(err, "Não foi possível cancelar a visita."));
      throw err;
    } finally {
      setCancelLoading(null);
    }
  };

  const retryOverview = (): void => {
    void queryClient.invalidateQueries({ queryKey: portalKeys.overview() });
    if (activeDeal?.id) void queryClient.invalidateQueries({ queryKey: portalKeys.deal(activeDeal.id) });
  };

  const toggleFavorite = async (propertyId: string): Promise<void> => {
    if (!activeDeal?.id || toggleFavoriteMutation.isPending) return;
    const favorite = !favoriteIds.has(propertyId);
    try {
      await toggleFavoriteMutation.mutateAsync({ propertyId, favorite });
      toast.success(favorite ? "Imóvel salvo nos favoritos." : "Imóvel removido dos favoritos.");
    } catch {
      toast.error("Não foi possível atualizar favoritos.");
    }
  };

  const overviewRefetch = (): void => {
    void overviewQuery.refetch();
  };

  return {
    greeting,
    deals,
    activeDeal,
    activeDealId,
    isLoading,
    error,
    retry,
    setActiveDealId,
    activeProperty,
    checklist,
    recommendations,
    isChecklistLoading,
    isPropertyLoading,
    isRecommendationsLoading,
    propertyError,
    recommendationsError,
    hasPropertyError: propertyQuery.isError,
    hasRecommendationsError: recommendationsQuery.isError,
    hasChecklistError: checklistQuery.isError,
    overview,
    overviewLoading,
    overviewError,
    activeOverviewLead,
    standaloneLeads,
    visitLead,
    dealIdByLead,
    persona,
    copy,
    visitOpen,
    setVisitOpen,
    cancelLoading,
    favoriteIds,
    toggleFavoriteMutation,
    chatOpening,
    selectOverviewLead,
    openVisitPicker,
    handleRequestVisit,
    handleOpenChat,
    handleCancelVisit,
    toggleFavorite,
    refreshChecklist,
    retryOverview,
    overviewRefetch,
  };
}
