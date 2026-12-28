import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  portalService,
  type CreateMaintenanceTicketRequest,
  type CreateTicketRequest,
  type PortalTicket,
} from "../services/portal.service";
import { portalKeys } from "./queryKeys";
import { usePortalDealMaintenance, usePortalDealTickets } from "./useDealResources";
import { usePortalPersona } from "./usePortalPersona";
import { useAddTicketComment, useCreateDealMaintenance, useCreateDealTicket } from "./useDealMutations";
import { usePortalWebSocket } from "./usePortalWebSocket";
import { usePortalDeals } from "../context/PortalDealsContext";

export type ChamadosTab = "all" | "support" | "maintenance" | "billing";

export function formatDateBR(dateStr: string) {
  try {
    return new Date(dateStr).toLocaleDateString("pt-BR");
  } catch {
    return dateStr;
  }
}

export function maintenanceStatusLabel(status?: string) {
  const s = (status || "").toLowerCase();
  if (s === "em análise" || s === "em analise") return "Em análise";
  if (s === "em andamento") return "Em andamento";
  if (s === "concluído" || s === "concluido") return "Concluído";
  if (s === "cancelado") return "Cancelado";
  return status || "-";
}

export function maintenanceTimelineIndex(status?: string) {
  const s = (status || "").toLowerCase();
  if (s === "cancelado") return 0;
  if (s === "concluído" || s === "concluido") return 3;
  if (s === "em andamento") return 2;
  if (s === "em análise" || s === "em analise") return 1;
  return 0;
}

export function usePortalChamados() {
  const location = useLocation();
  const [createOpen, setCreateOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tab, setTab] = useState<ChamadosTab>("all");
  const [query, setQuery] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedMaintenanceId, setSelectedMaintenanceId] = useState<string | null>(null);
  const [newComment, setNewComment] = useState("");
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [commentPreviews, setCommentPreviews] = useState<string[]>([]);
  const [isSendingComment, setIsSendingComment] = useState(false);
  const [form, setForm] = useState<CreateTicketRequest>({
    type: "support",
    category: "general",
    priority: "medium",
    subject: "",
    description: "",
  });
  const [maintenanceForm, setMaintenanceForm] = useState<CreateMaintenanceTicketRequest>({
    type: "Manutenção",
    category: "Geral",
    priority: "Media",
    description: "",
  });
  const [maintenanceFiles, setMaintenanceFiles] = useState<File[]>([]);
  const [maintenancePreviews, setMaintenancePreviews] = useState<string[]>([]);

  const { onMessage } = usePortalWebSocket();
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId } = usePortalDeals();
  const { copy } = usePortalPersona();
  const dealId = activeDeal?.id;
  const queryClient = useQueryClient();

  const ticketsQuery = usePortalDealTickets(dealId);
  const maintenanceQuery = usePortalDealMaintenance(dealId);
  const tickets = useMemo(() => ticketsQuery.data ?? [], [ticketsQuery.data]);
  const maintenanceTickets = useMemo(() => maintenanceQuery.data ?? [], [maintenanceQuery.data]);
  const isTicketsLoading = ticketsQuery.isPending && Boolean(dealId);
  const isMaintenanceLoading = maintenanceQuery.isPending && Boolean(dealId);

  const createMaintenance = useCreateDealMaintenance(dealId);
  const createTicket = useCreateDealTicket(dealId);
  const addComment = useAddTicketComment(selectedTicketId ?? undefined, dealId);

  const selectedTicketQuery = useQuery<PortalTicket>({
    queryKey: selectedTicketId ? portalKeys.ticket(selectedTicketId) : [...portalKeys.all(), "ticket", ""],
    queryFn: () => portalService.getTicketById(selectedTicketId!),
    enabled: Boolean(selectedTicketId),
  });
  const selectedTicket = selectedTicketQuery.data ?? null;

  const ticketsError = ticketsQuery.isError;
  const maintenanceError = maintenanceQuery.isError;

  // Revoke comment preview URLs on unmount/change
  useEffect(() => {
    return () => {
      for (const u of commentPreviews) URL.revokeObjectURL(u);
    };
  }, [commentPreviews]);

  // Revoke maintenance preview URLs on unmount/change
  useEffect(() => {
    return () => {
      for (const u of maintenancePreviews) URL.revokeObjectURL(u);
    };
  }, [maintenancePreviews]);

  // Reset selection when deal changes
  useEffect(() => {
    setSelectedTicketId(null);
    setSelectedMaintenanceId(null);
    setCreateOpen(false);
    setNewComment("");
    setCommentFiles([]);
    setCommentPreviews([]);
    setMaintenanceFiles([]);
    setMaintenancePreviews([]);
  }, [dealId]);

  // Sync tab and optional ?ticket= deep-link from URL query param
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const raw = params.get("tab");
    if (raw === "all" || raw === "support" || raw === "maintenance" || raw === "billing") {
      setTab(raw);
      if (raw === "support" || raw === "billing") setForm((p) => ({ ...p, type: raw }));
    }
    const ticketParam = params.get("ticket");
    if (ticketParam) {
      setSelectedTicketId(ticketParam);
    }
  }, [location.search]);

  // Deep-link ?rental_id= (links vindos de PortalRentalDetails)
  const rentalIdFromUrl = useMemo(() => {
    try {
      return new URLSearchParams(location.search).get("rental_id");
    } catch {
      return null;
    }
  }, [location.search]);
  const appliedRentalIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rentalIdFromUrl || appliedRentalIdRef.current === rentalIdFromUrl) return;
    let cancelled = false;
    portalService
      .getMyRentals()
      .then((rentals) => {
        if (cancelled) return;
        const match = (rentals ?? []).find((item) => item.rental.id === rentalIdFromUrl);
        if (match?.rental.deal_id) {
          appliedRentalIdRef.current = rentalIdFromUrl;
          setActiveDealId(match.rental.deal_id);
          setTab("maintenance");
        }
      })
      .catch(() => {
        // Best-effort deep-link resolution.
      });
    return () => {
      cancelled = true;
    };
  }, [rentalIdFromUrl, setActiveDealId]);

  // WebSocket invalidation
  useEffect(() => {
    return onMessage((type, payload) => {
      if (type === "ticket_update" || type === "ticket_comment") {
        if (payload?.deal_id && payload.deal_id !== dealId) return;
        if (dealId) queryClient.invalidateQueries({ queryKey: portalKeys.dealTickets(dealId) });
        if (selectedTicketId) {
          queryClient.invalidateQueries({ queryKey: portalKeys.ticket(selectedTicketId) });
        }
      }
    });
  }, [onMessage, dealId, selectedTicketId, queryClient]);

  // Handle tab side-effects
  useEffect(() => {
    if (tab === "maintenance") {
      setSelectedTicketId(null);
      setCreateOpen(false);
    }
    if (tab === "support" || tab === "billing") {
      setForm((p) => ({ ...p, type: tab }));
    }
    if (tab !== "maintenance") {
      setSelectedMaintenanceId(null);
    }
  }, [tab]);

  const selectedMaintenance = useMemo(() => {
    if (!selectedMaintenanceId) return null;
    return maintenanceTickets.find((t) => t.id === selectedMaintenanceId) || null;
  }, [maintenanceTickets, selectedMaintenanceId]);

  const reload = () => {
    if (!dealId) return;
    queryClient.invalidateQueries({ queryKey: portalKeys.dealTickets(dealId) });
  };

  const reloadMaintenance = () => {
    if (!dealId) return;
    queryClient.invalidateQueries({ queryKey: portalKeys.dealMaintenance(dealId) });
  };

  const filtered = useMemo(() => {
    const byType = (t: PortalTicket) => {
      if (tab === "all") return true;
      if (tab === "billing") return t.type === "billing";
      return t.type === tab;
    };
    const q = query.trim().toLowerCase();
    const byQuery = (t: PortalTicket) => {
      if (!q) return true;
      return (
        (t.subject || "").toLowerCase().includes(q) ||
        (t.category || "").toLowerCase().includes(q) ||
        (t.description || "").toLowerCase().includes(q)
      );
    };
    return tickets.filter((t) => byType(t) && byQuery(t));
  }, [tickets, tab, query]);

  const filteredMaintenance = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return maintenanceTickets;
    return maintenanceTickets.filter((t) => {
      return (
        (t.category || "").toLowerCase().includes(q) ||
        (t.type || "").toLowerCase().includes(q) ||
        (t.description || "").toLowerCase().includes(q) ||
        (t.status || "").toLowerCase().includes(q)
      );
    });
  }, [maintenanceTickets, query]);

  const sorted = useMemo(() => [...filtered].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)), [filtered]);
  const sortedMaintenance = useMemo(
    () => [...filteredMaintenance].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [filteredMaintenance],
  );

  const counts = useMemo(() => {
    const openTicketStatuses = new Set(["open", "assigned", "in_progress", "awaiting_client"]);
    const openTickets = tickets.filter((t) => openTicketStatuses.has((t.status || "").toLowerCase())).length;
    const openSupport = tickets.filter((t) => t.type === "support" && openTicketStatuses.has((t.status || "").toLowerCase())).length;
    const openBilling = tickets.filter((t) => t.type === "billing" && openTicketStatuses.has((t.status || "").toLowerCase())).length;
    const openMaintenance = maintenanceTickets.filter(
      (t) => (t.status || "").toLowerCase() !== "concluído" && (t.status || "").toLowerCase() !== "concluido",
    ).length;
    return {
      all: openTickets + openMaintenance,
      support: openSupport,
      billing: openBilling,
      maintenance: openMaintenance,
    };
  }, [tickets, maintenanceTickets]);

  const handleFileSelectComment = (files: File[]) => {
    for (const u of commentPreviews) URL.revokeObjectURL(u);
    setCommentFiles(files);
    setCommentPreviews(files.map((f) => URL.createObjectURL(f)));
  };

  const handleFileSelectMaintenance = (files: File[]) => {
    for (const u of maintenancePreviews) URL.revokeObjectURL(u);
    setMaintenanceFiles(files);
    setMaintenancePreviews(files.map((f) => URL.createObjectURL(f)));
  };

  const handleCreateTicket = async () => {
    if (!dealId) return;
    setIsSubmitting(true);
    try {
      const isMaintenance = tab === "maintenance" || (tab === "all" && form.type === "maintenance");
      if (isMaintenance) {
        if (!maintenanceForm.description.trim()) {
          toast.error("Descreva o problema para solicitar manutenção.");
          return;
        }
        const keys: string[] = [];
        if (maintenanceFiles.length > 0) {
          for (const f of maintenanceFiles) {
            const urlData = await portalService.getDealMaintenanceAttachmentUploadURL(dealId, {
              file_name: f.name,
              content_type: f.type || "application/octet-stream",
              file_size: f.size,
            });
            const putResp = await fetch(urlData.upload_url, {
              method: "PUT",
              body: f,
              headers: { "Content-Type": f.type || "application/octet-stream" },
            });
            if (!putResp.ok) throw new Error("PUT failed: " + putResp.status);
            await portalService.completeDealMaintenanceAttachmentUpload(dealId, { storage_key: urlData.storage_key });
            keys.push(urlData.storage_key);
          }
        }
        await createMaintenance.mutateAsync({
          type: maintenanceForm.type,
          category: maintenanceForm.category,
          priority: maintenanceForm.priority,
          description: maintenanceForm.description.trim(),
          attachments: keys,
        });
        toast.success("Solicitação de manutenção enviada!");
        setMaintenanceForm((prev) => ({ ...prev, description: "" }));
        for (const u of maintenancePreviews) URL.revokeObjectURL(u);
        setMaintenanceFiles([]);
        setMaintenancePreviews([]);
        setCreateOpen(false);
        return;
      }

      if (!form.subject.trim() || !form.description.trim()) {
        toast.error("Preencha assunto e descrição para abrir o chamado.");
        return;
      }
      const created = await createTicket.mutateAsync(form);
      toast.success("Chamado aberto com sucesso!");
      setForm((prev) => ({ ...prev, subject: "", description: "" }));
      setSelectedTicketId(created.id);
      setCreateOpen(false);
    } catch {
      toast.error("Não foi possível abrir o chamado.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddComment = async () => {
    if (!selectedTicketId || isSendingComment) return;
    if (!newComment.trim()) return;
    const ticketId = selectedTicketId;
    const clientRequestId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setIsSendingComment(true);
    try {
      const keys: string[] = [];
      if (commentFiles.length > 0) {
        for (const f of commentFiles) {
          const urlData = await portalService.getTicketAttachmentUploadURL(ticketId, {
            file_name: f.name,
            content_type: f.type || "application/octet-stream",
            file_size: f.size,
          });
          const putResp = await fetch(urlData.upload_url, {
            method: "PUT",
            body: f,
            headers: { "Content-Type": f.type || "application/octet-stream" },
          });
          if (!putResp.ok) throw new Error("PUT failed: " + putResp.status);
          await portalService.completeTicketAttachmentUpload(ticketId, { storage_key: urlData.storage_key });
          keys.push(urlData.storage_key);
        }
      }
      await addComment.mutateAsync({
        content: newComment.trim(),
        attachments: keys,
        clientRequestId,
        targetTicketId: ticketId,
        targetDealId: dealId,
      });
      setNewComment("");
      for (const u of commentPreviews) URL.revokeObjectURL(u);
      setCommentFiles([]);
      setCommentPreviews([]);
    } catch {
      toast.error("Não foi possível enviar o comentário.");
    } finally {
      setIsSendingComment(false);
    }
  };

  return {
    // deal context
    deals,
    activeDeal,
    activeDealId,
    isLoading,
    setActiveDealId,
    dealId,
    copy,
    // tab & search
    tab,
    setTab,
    query,
    setQuery,
    // create form
    createOpen,
    setCreateOpen,
    isSubmitting,
    form,
    setForm,
    maintenanceForm,
    setMaintenanceForm,
    maintenanceFiles,
    maintenancePreviews,
    handleFileSelectMaintenance,
    handleCreateTicket,
    // ticket list
    sorted,
    sortedMaintenance,
    counts,
    isTicketsLoading,
    isMaintenanceLoading,
    ticketsError,
    maintenanceError,
    reload,
    reloadMaintenance,
    // ticket detail
    selectedTicketId,
    setSelectedTicketId,
    selectedTicket,
    selectedTicketQuery,
    isSendingComment,
    newComment,
    setNewComment,
    commentFiles,
    commentPreviews,
    handleFileSelectComment,
    handleAddComment,
    // maintenance detail
    selectedMaintenanceId,
    setSelectedMaintenanceId,
    selectedMaintenance,
  };
}
