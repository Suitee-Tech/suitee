import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { format as formatDateFns } from "date-fns";
import { toast } from "sonner";
import { portalKeys } from "./queryKeys";
import { usePortalDealQuery } from "./useDeals";
import { usePortalDealProperty, usePortalDealChecklist, usePortalDealAppointments } from "./useDealResources";
import { usePortalContact } from "./usePortalContact";
import { usePortalWebSocket } from "./usePortalWebSocket";
import { usePortalAuth } from "../context/PortalAuthContext";
import { usePortalDeals } from "../context/PortalDealsContext";
import { newestDeal } from "../../../shared/deals/revisions";
import {
  portalService,
  PortalAppointment,
  PortalPartyFieldsUpdateRequest,
  PortalSignatureView,
} from "../services/portal.service";
import { ChecklistItemDTO, type DealStatus } from "../../../shared/services/deal.service";
import { PORTAL_DEAL_STAGES } from "../pages/PortalDealDetail.presentation";

/** Mensagem do servidor quando existe; senão o texto genérico do fluxo. */
export function uploadErrorMessage(error: unknown): string {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  return typeof message === "string" && message.trim() ? message : "Erro ao enviar documento.";
}

export function usePortalDealDetail(id: string | undefined, requestedStage?: DealStatus | null) {
  const queryClient = useQueryClient();
  const dealQuery = usePortalDealQuery(id);
  const propertyQuery = usePortalDealProperty(id);
  const checklistQuery = usePortalDealChecklist(id);
  const appointmentsQuery = usePortalDealAppointments(id);

  const property = propertyQuery.data ?? null;
  const checklist = useMemo(() => checklistQuery.data ?? [], [checklistQuery.data]);
  const appointments = useMemo(() => appointmentsQuery.data ?? [], [appointmentsQuery.data]);

  const loading =
    Boolean(id) &&
    [dealQuery, propertyQuery, checklistQuery, appointmentsQuery].some((q) => q.isPending);

  const resourceErrors = {
    deal: dealQuery.isError,
    property: propertyQuery.isError,
    checklist: checklistQuery.isError,
    appointments: appointmentsQuery.isError,
  };

  // ── Setters backed by query cache ──────────────────────────────────────────
  const setChecklist = useCallback(
    (update: ChecklistItemDTO[] | ((current: ChecklistItemDTO[]) => ChecklistItemDTO[])) => {
      if (id)
        queryClient.setQueryData<ChecklistItemDTO[]>(
          portalKeys.dealChecklist(id),
          (current) => (typeof update === "function" ? update(current ?? []) : update),
        );
    },
    [id, queryClient],
  );

  const setAppointments = useCallback(
    (update: PortalAppointment[] | ((current: PortalAppointment[]) => PortalAppointment[])) => {
      if (id)
        queryClient.setQueryData<PortalAppointment[]>(
          portalKeys.dealAppointments(id),
          (current) => (typeof update === "function" ? update(current ?? []) : update),
        );
    },
    [id, queryClient],
  );

  // ── Local state ────────────────────────────────────────────────────────────
  const [editingAppointment, setEditingAppointment] = useState<PortalAppointment | null>(null);
  const [cancellingAppointment, setCancellingAppointment] = useState<PortalAppointment | null>(
    null,
  );
  const [busyAppointmentId, setBusyAppointmentId] = useState<string | null>(null);
  const [expandedStage, setExpandedStage] = useState<number | null>(null);
  const [signatureRealtimeNonce, setSignatureRealtimeNonce] = useState(0);
  const [signatureView, setSignatureView] = useState<PortalSignatureView | null>(null);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectCounterValue, setRejectCounterValue] = useState<number | null>(null);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [isSubmittingProposal, setIsSubmittingProposal] = useState(false);

  // ── Context / auth ─────────────────────────────────────────────────────────
  const { user } = usePortalAuth();
  const { getDeal, invalidateDeal, updateDeal } = usePortalDeals();
  const { onMessage } = usePortalWebSocket();
  const { openContact, opening: chatLoadingDeal } = usePortalContact();

  // ── Merged deal (context + query) ──────────────────────────────────────────
  const cachedDeal = id ? getDeal(id) : null;
  const deal =
    cachedDeal && dealQuery.data
      ? newestDeal(dealQuery.data, cachedDeal)
      : (dealQuery.data ?? cachedDeal);

  // ── Derived values ─────────────────────────────────────────────────────────
  const editingAppointmentValues = useMemo(
    () =>
      editingAppointment
        ? {
            date: new Date(`${editingAppointment.date}T12:00:00`),
            startTime: editingAppointment.time,
            endTime: editingAppointment.end_time,
            note: editingAppointment.description || "",
          }
        : undefined,
    [editingAppointment],
  );

  const myLeadId = useMemo(() => {
    const parties = deal?.parties ?? [];
    const mine = parties.find((party) => party.id === deal?.my_party_id);
    return mine?.lead_id ?? "";
  }, [deal?.my_party_id, deal?.parties]);

  // ── WebSocket effects ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    const unsubscribe = onMessage((type, payload) => {
      if (type === "signature_update") {
        if (!payload?.deal_id || payload.deal_id === id) {
          setSignatureRealtimeNonce((n) => n + 1);
        }
      }
      if (
        type === "appointment_update" &&
        (payload?.deal_id === id ||
          (user?.id &&
            deal?.tenant_id &&
            !payload?.deal_id &&
            payload?.tenant_id === deal.tenant_id &&
            payload?.customer_account_id === user?.id) ||
          appointments.some((appointment) => appointment.id === payload?.appointment_id))
      ) {
        void queryClient.invalidateQueries({ queryKey: portalKeys.dealAppointments(id) });
      }
    });
    return unsubscribe;
  }, [onMessage, id, queryClient, deal?.tenant_id, user?.id, appointments]);

  // Reset modals when navigating to a different deal
  useEffect(() => {
    setEditingAppointment(null);
    setCancellingAppointment(null);
    setScheduleModalOpen(false);
  }, [id]);

  // Auto-expand requested stage (e.g. ?etapa=ANALYSIS) or current deal stage
  const dealStatus = deal?.status;
  useEffect(() => {
    if (requestedStage) {
      const requestedIdx = PORTAL_DEAL_STAGES.findIndex((s) => s.key === requestedStage);
      if (requestedIdx >= 0) {
        setExpandedStage(requestedIdx);
        return;
      }
    }
    if (dealStatus) {
      const idx = PORTAL_DEAL_STAGES.findIndex((s) => s.key === dealStatus);
      if (idx >= 0) setExpandedStage(idx);
    }
  }, [dealStatus, requestedStage]);

  // Fetch signature view
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    portalService
      .getDealSignature(id)
      .then((v) => {
        if (!cancelled) setSignatureView(v);
      })
      .catch(() => {
        if (!cancelled) setSignatureView(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, signatureRealtimeNonce]);

  // ── Handlers ───────────────────────────────────────────────────────────────
  const retryLoad = useCallback(() => {
    if (id) void queryClient.invalidateQueries({ queryKey: portalKeys.deal(id) });
    setSignatureRealtimeNonce((n) => n + 1);
  }, [id, queryClient]);

  const refreshAppointmentsAfterAction = useCallback(async () => {
    if (id) await queryClient.invalidateQueries({ queryKey: portalKeys.dealAppointments(id) });
  }, [id, queryClient]);

  const visitActionError = (err: unknown, fallback: string) => {
    const message =
      isAxiosError<{ message?: string }>(err) && (err.response?.status ?? 500) < 500
        ? err.response?.data?.message
        : undefined;
    return message || fallback;
  };

  const updateChecklistPartyFields = useCallback(
    async (itemId: string, req: PortalPartyFieldsUpdateRequest) => {
      if (!id) return;
      const updatedDeal = await portalService.updateChecklistPartyFields(id, itemId, req);
      updateDeal(id, (prev) => ({
        ...prev,
        parties: updatedDeal.parties,
        checklist: updatedDeal.checklist,
      }));
      if (Array.isArray(updatedDeal.checklist)) {
        setChecklist(updatedDeal.checklist);
      }
    },
    [id, updateDeal, setChecklist],
  );

  const handleUpload = useCallback(
    async (itemId: string, file: File) => {
      if (!id) return;
      const previousItem = checklist.find((item) => item.id === itemId);
      try {
        const optimisticUploadedAt = new Date().toISOString();
        setChecklist((prev) =>
          prev.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: "UPLOADED",
                  file_name: file.name,
                  file_size: file.size,
                  content_type: file.type || it.content_type,
                  uploaded_at: optimisticUploadedAt,
                }
              : it,
          ),
        );
        updateDeal(id, (prev) => ({
          ...prev,
          checklist: (prev.checklist || []).map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: "UPLOADED",
                  file_name: file.name,
                  file_size: file.size,
                  content_type: file.type || it.content_type,
                  uploaded_at: optimisticUploadedAt,
                }
              : it,
          ),
        }));
        await portalService.uploadChecklistItem(id, itemId, file);
        toast.success("Documento enviado com sucesso!");
        const c = await portalService.getDealChecklist(id);
        const checklistList = Array.isArray(c) ? c : [];
        setChecklist(checklistList);
        updateDeal(id, (prev) => ({ ...prev, checklist: checklistList }));
        await invalidateDeal(id);
      } catch (error: unknown) {
        if (previousItem) {
          const rollbackItem = previousItem;
          setChecklist((prev) => prev.map((item) => (item.id === itemId ? rollbackItem : item)));
          updateDeal(id, (prev) => ({
            ...prev,
            checklist: (prev.checklist || []).map((item) =>
              item.id === itemId ? rollbackItem : item,
            ),
          }));
        }
        toast.error(uploadErrorMessage(error));
      }
    },
    [checklist, id, invalidateDeal, updateDeal, setChecklist],
  );

  const handleAcceptProposal = async (proposalId: string) => {
    if (!id) return;
    try {
      setIsSubmittingProposal(true);
      const updatedDeal = await portalService.acceptProposal(id, proposalId);
      const updatedProposal = updatedDeal?.proposals?.find((p) => p.id === proposalId);
      if (updatedDeal && Array.isArray(updatedDeal.proposals)) {
        updateDeal(id, (prev) => ({
          ...prev,
          ...updatedDeal,
        }));
      } else if (deal?.my_party_id) {
        updateDeal(id, (prev) => ({
          ...prev,
          proposals: (prev.proposals || []).map((p) =>
            p.id === proposalId
              ? {
                  ...p,
                  accepted_by: [
                    ...(p.accepted_by ?? []),
                    {
                      party_id: deal.my_party_id!,
                      role: deal.my_role ?? (deal.type === "RENT" ? "tenant" : "buyer"),
                      accepted_at: new Date().toISOString(),
                    },
                  ],
                }
              : p,
          ),
        }));
      }
      if (updatedProposal?.status === "ACCEPTED") {
        toast.success("Proposta aceita por todas as partes! A equipe foi notificada.");
      } else {
        toast.success("Seu aceite foi registrado! Aguardando confirmação das demais partes.");
      }
      await invalidateDeal(id);
    } catch (error: unknown) {
      toast.error(visitActionError(error, "Não foi possível registrar seu aceite."));
    } finally {
      setIsSubmittingProposal(false);
    }
  };

  const handleRejectClick = (proposalId: string) => {
    setSelectedProposalId(proposalId);
    setRejectReason("");
    setRejectCounterValue(null);
    setRejectModalOpen(true);
  };

  const handleRejectConfirm = async () => {
    if (!id || !selectedProposalId) return;
    if (!rejectReason.trim()) {
      toast.error("O motivo é obrigatório.");
      return;
    }
    const counterValue = rejectCounterValue === null ? undefined : rejectCounterValue;
    try {
      setIsSubmittingProposal(true);
      await portalService.rejectProposal(id, selectedProposalId, rejectReason, counterValue);
      toast.success(
        counterValue != null
          ? "Contraproposta enviada com sucesso."
          : "Proposta recusada.",
      );
      const nextStatus = counterValue != null ? "COUNTER_OFFER" : "REJECTED";
      updateDeal(id, (prev) => ({
        ...prev,
        proposals: (prev.proposals || []).map((p) =>
          p.id === selectedProposalId
            ? {
                ...p,
                status: nextStatus,
                ...(counterValue != null ? { counter_value: counterValue, accepted_by: [] } : {}),
              }
            : p,
        ),
      }));
      await invalidateDeal(id);
      setRejectModalOpen(false);
    } catch (error: unknown) {
      toast.error(visitActionError(error, "Erro ao recusar proposta."));
    } finally {
      setIsSubmittingProposal(false);
    }
  };

  const handleScheduleSubmit = async (data: {
    date: Date;
    startTime: string;
    endTime: string;
    note?: string;
  }) => {
    if (!id) return;
    const editing = editingAppointment;
    setBusyAppointmentId(editing?.id || null);
    try {
      const payload = {
        date: formatDateFns(data.date, "yyyy-MM-dd"),
        time: data.startTime,
        end_time: data.endTime,
        description: data.note || "",
      };
      const updated = editing
        ? await portalService.updateDealAppointment(id, editing.id, {
            ...payload,
            expected_updated_at: editing.updated_at!,
          })
        : await portalService.createDealAppointment(id, {
            ...payload,
            title: "Visita",
            type: "Visita",
          });
      await queryClient.cancelQueries({ queryKey: portalKeys.dealAppointments(id), exact: true });
      setAppointments((current) =>
        editing ? current.map((a) => (a.id === updated.id ? updated : a)) : [...current, updated],
      );
      toast.success(editing ? "Horário da visita alterado!" : "Visita solicitada!");
      setScheduleModalOpen(false);
      setEditingAppointment(null);
      void refreshAppointmentsAfterAction();
    } catch (err: unknown) {
      const message = visitActionError(
        err,
        editing
          ? "Não foi possível alterar o horário da visita."
          : "Não foi possível agendar a visita.",
      );
      toast.error(message);
      throw new Error(message);
    } finally {
      setBusyAppointmentId(null);
    }
  };

  const handleCancelAppointment = async () => {
    if (!id || !cancellingAppointment) return;
    setBusyAppointmentId(cancellingAppointment.id);
    try {
      const updated = await portalService.cancelDealAppointment(
        id,
        cancellingAppointment.id,
        cancellingAppointment.updated_at!,
      );
      await queryClient.cancelQueries({ queryKey: portalKeys.dealAppointments(id), exact: true });
      setAppointments((current) => current.map((a) => (a.id === updated.id ? updated : a)));
      toast.success("Visita cancelada.");
      setCancellingAppointment(null);
      void refreshAppointmentsAfterAction();
    } catch (err: unknown) {
      toast.error(visitActionError(err, "Não foi possível cancelar a visita."));
      throw err;
    } finally {
      setBusyAppointmentId(null);
    }
  };

  const handleOpenChatDeal = () => openContact({ leadId: myLeadId, dealId: deal?.id });

  const scrollToStage = useCallback((status: import("../../../shared/services/deal.service").DealStatus) => {
    const stageIndex = PORTAL_DEAL_STAGES.findIndex((stage) => stage.key === status);
    if (stageIndex < 0) return;
    setExpandedStage(stageIndex);
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        document
          .getElementById("portal-stage-" + status.toLowerCase())
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, []);

  return {
    // Queries / data
    deal,
    property,
    checklist,
    appointments,
    loading,
    resourceErrors,
    // Query objects (for error/data checks in JSX)
    checklistQuery,
    appointmentsQuery,
    // State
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
    // Auth / context
    user,
    chatLoadingDeal,
    // Handlers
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
  };
}
