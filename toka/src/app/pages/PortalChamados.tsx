import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useLocation } from "react-router";
import { ArrowLeft, Plus, Wrench } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/skeleton";
import { toast } from "sonner";
import { Badge } from "../components/ui/badge";
import { DealSwitcher } from "../components/portal/DealSwitcher";
import { usePortalDeals } from "../context/PortalDealsContext";
import { portalService, type CreateMaintenanceTicketRequest, type CreateTicketRequest, type PortalMaintenanceTicket, type PortalTicket } from "../services/portal.service";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";

function formatDateBR(dateStr: string) {
  try {
    return new Date(dateStr).toLocaleDateString("pt-BR");
  } catch {
    return dateStr;
  }
}

export function PortalChamados() {
  const navigate = useNavigate();
  const location = useLocation();
  const [tickets, setTickets] = useState<PortalTicket[]>([]);
  const [maintenanceTickets, setMaintenanceTickets] = useState<PortalMaintenanceTicket[]>([]);
  const [isTicketsLoading, setIsTicketsLoading] = useState(false);
  const [isMaintenanceLoading, setIsMaintenanceLoading] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [maintenanceError, setMaintenanceError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tab, setTab] = useState<"all" | "support" | "maintenance" | "billing">("all");
  const [query, setQuery] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<PortalTicket | null>(null);
  const [selectedMaintenanceId, setSelectedMaintenanceId] = useState<string | null>(null);
  const [newComment, setNewComment] = useState("");
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [commentPreviews, setCommentPreviews] = useState<string[]>([]);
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
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId, invalidateDeal } = usePortalDeals();

  const dealId = activeDeal?.id;

  useEffect(() => {
    return () => {
      for (const u of commentPreviews) URL.revokeObjectURL(u);
    };
  }, [commentPreviews]);

  useEffect(() => {
    return () => {
      for (const u of maintenancePreviews) URL.revokeObjectURL(u);
    };
  }, [maintenancePreviews]);

  const reload = async () => {
    if (!dealId) return;
    setIsTicketsLoading(true);
    setTicketsError(null);
    try {
      const t = await portalService.getDealTickets(dealId);
      setTickets(Array.isArray(t) ? t : []);
    } catch {
      setTicketsError("Não foi possível carregar seus chamados. Tente novamente.");
      setTickets([]);
    } finally {
      setIsTicketsLoading(false);
    }
  };

  const reloadMaintenance = async () => {
    if (!dealId) return;
    setIsMaintenanceLoading(true);
    setMaintenanceError(null);
    try {
      const t = await portalService.getDealMaintenance(dealId);
      setMaintenanceTickets(Array.isArray(t) ? t : []);
    } catch {
      setMaintenanceError("Não foi possível carregar suas solicitações. Tente novamente.");
      setMaintenanceTickets([]);
    } finally {
      setIsMaintenanceLoading(false);
    }
  };

  useEffect(() => {
    if (!dealId) return;
    reload();
    reloadMaintenance();
  }, [dealId]);

  useEffect(() => {
    const raw = new URLSearchParams(location.search).get("tab");
    if (raw === "all" || raw === "support" || raw === "maintenance" || raw === "billing") {
        setTab(raw);
        if (raw === "support" || raw === "billing") setForm((p) => ({ ...p, type: raw }));
    }
  }, [location.search]);

  useEffect(() => {
    return onMessage((type, payload) => {
      if (type === "ticket_update" || type === "ticket_comment") {
        if (payload?.deal_id && payload.deal_id !== dealId) return;
        reload();
        if (selectedTicketId) {
          portalService.getTicketById(selectedTicketId).then(setSelectedTicket).catch(() => {});
        }
      }
    });
  }, [onMessage, dealId, selectedTicketId]);

  useEffect(() => {
    if (tab === "maintenance") {
      setSelectedTicketId(null);
      setSelectedTicket(null);
      setCreateOpen(false);
    }
    if (tab === "support" || tab === "billing") {
      setForm((p) => ({ ...p, type: tab }));
    }
    if (tab !== "maintenance") {
      setSelectedMaintenanceId(null);
    }
  }, [tab]);

  useEffect(() => {
    if (!selectedTicketId) {
      setSelectedTicket(null);
      return;
    }
    portalService.getTicketById(selectedTicketId).then(setSelectedTicket).catch(() => setSelectedTicket(null));
  }, [selectedTicketId]);

  const selectedMaintenance = useMemo(() => {
    if (!selectedMaintenanceId) return null;
    return maintenanceTickets.find((t) => t.id === selectedMaintenanceId) || null;
  }, [maintenanceTickets, selectedMaintenanceId]);

  const ticketStatusLabel = (status?: string) => {
    const s = (status || "").toLowerCase();
    if (s === "open") return "Aberto";
    if (s === "assigned") return "Atribuído";
    if (s === "in_progress") return "Em andamento";
    if (s === "awaiting_client") return "Aguardando você";
    if (s === "resolved") return "Resolvido";
    if (s === "closed") return "Fechado";
    return status || "-";
  };

  const maintenanceStatusLabel = (status?: string) => {
    const s = (status || "").toLowerCase();
    if (s === "em análise" || s === "em analise") return "Em análise";
    if (s === "em andamento") return "Em andamento";
    if (s === "concluído" || s === "concluido") return "Concluído";
    if (s === "cancelado") return "Cancelado";
    return status || "-";
  };

  const maintenanceTimelineIndex = (status?: string) => {
    const s = (status || "").toLowerCase();
    if (s === "cancelado") return 0;
    if (s === "concluído" || s === "concluido") return 3;
    if (s === "em andamento") return 2;
    if (s === "em análise" || s === "em analise") return 1;
    return 0;
  };

  const onCreate = async () => {
    if (!dealId) return;
    setIsSubmitting(true);
    try {
      if (tab === "maintenance") {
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
            const putResp = await fetch(urlData.upload_url, { method: "PUT", body: f, headers: { "Content-Type": f.type || "application/octet-stream" } });
            if (!putResp.ok) throw new Error(`PUT failed: ${putResp.status}`);
            await portalService.completeDealMaintenanceAttachmentUpload(dealId, { storage_key: urlData.storage_key });
            keys.push(urlData.storage_key);
          }
        }
        await portalService.createDealMaintenance(dealId, {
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
        await reloadMaintenance();
        await invalidateDeal(dealId);
        setCreateOpen(false);
        return;
      }

      if (!form.subject.trim() || !form.description.trim()) {
        toast.error("Preencha assunto e descrição para abrir o chamado.");
        return;
      }
      const created = await portalService.createDealTicket(dealId, form);
      toast.success("Chamado aberto com sucesso!");
      setForm((prev) => ({ ...prev, subject: "", description: "" }));
      await reload();
      await invalidateDeal(dealId);
      setSelectedTicketId(created.id);
      setCreateOpen(false);
    } catch {
      toast.error("Não foi possível abrir o chamado.");
    } finally {
      setIsSubmitting(false);
    }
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
    [filteredMaintenance]
  );

  const counts = useMemo(() => {
    const openTicketStatuses = new Set(["open", "assigned", "in_progress", "awaiting_client"]);
    const openTickets = tickets.filter((t) => openTicketStatuses.has((t.status || "").toLowerCase())).length;
    const openSupport = tickets.filter((t) => t.type === "support" && openTicketStatuses.has((t.status || "").toLowerCase())).length;
    const openBilling = tickets.filter((t) => t.type === "billing" && openTicketStatuses.has((t.status || "").toLowerCase())).length;
    const openMaintenance = maintenanceTickets.filter((t) => (t.status || "").toLowerCase() !== "concluído" && (t.status || "").toLowerCase() !== "concluido").length;
    return {
      all: openTickets + openMaintenance,
      support: openSupport,
      billing: openBilling,
      maintenance: openMaintenance,
    };
  }, [tickets, maintenanceTickets]);

  const onSendComment = async () => {
    if (!selectedTicketId) return;
    if (!newComment.trim()) return;
    try {
      const keys: string[] = [];
      if (commentFiles.length > 0) {
        for (const f of commentFiles) {
          const urlData = await portalService.getTicketAttachmentUploadURL(selectedTicketId, {
            file_name: f.name,
            content_type: f.type || "application/octet-stream",
            file_size: f.size,
          });
          const putResp = await fetch(urlData.upload_url, { method: "PUT", body: f, headers: { "Content-Type": f.type || "application/octet-stream" } });
          if (!putResp.ok) throw new Error(`PUT failed: ${putResp.status}`);
          await portalService.completeTicketAttachmentUpload(selectedTicketId, { storage_key: urlData.storage_key });
          keys.push(urlData.storage_key);
        }
      }
      await portalService.addTicketComment(selectedTicketId, newComment.trim(), keys);
      setNewComment("");
      for (const u of commentPreviews) URL.revokeObjectURL(u);
      setCommentFiles([]);
      setCommentPreviews([]);
      const t = await portalService.getTicketById(selectedTicketId);
      setSelectedTicket(t);
      await reload();
    } catch {
      toast.error("Não foi possível enviar o comentário.");
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3 p-5 min-h-screen bg-[#fafafa]">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    );
  }

  if (!activeDeal) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">Chamados</h1>
        <div className="mt-8">
          <EmptyState
            icon={Wrench}
            title="Nenhum negócio encontrado"
            message="Você ainda não tem negócios ativos para abrir chamados."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">

      <header className="sticky top-0 z-10 bg-[#fafafa] px-5 pt-8 pb-4 flex items-center gap-4">
        <button
          onClick={() => navigate("/portal")}
          className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 transition-colors hover:bg-slate-200"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">{tab === "maintenance" ? "Manutenção" : "Chamados"}</h1>
      </header>

      <div className="px-5 mt-2">
        {deals.length > 1 && (
          <div className="mb-4">
            <DealSwitcher deals={deals} activeDealId={activeDealId} onSelect={setActiveDealId} title="Selecionar transação (chamados)" />
          </div>
        )}

        <div className="flex gap-2 overflow-auto pb-2">
          <button onClick={() => setTab("all")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "all" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>
            Todos <span className="ml-1 inline-flex min-w-5 h-5 px-1.5 items-center justify-center rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">{counts.all}</span>
          </button>
          <button onClick={() => setTab("support")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "support" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>
            Suporte <span className="ml-1 inline-flex min-w-5 h-5 px-1.5 items-center justify-center rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">{counts.support}</span>
          </button>
          <button onClick={() => setTab("maintenance")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "maintenance" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>
            Manutenção <span className="ml-1 inline-flex min-w-5 h-5 px-1.5 items-center justify-center rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">{counts.maintenance}</span>
          </button>
          <button onClick={() => setTab("billing")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "billing" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>
            Financeiro <span className="ml-1 inline-flex min-w-5 h-5 px-1.5 items-center justify-center rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">{counts.billing}</span>
          </button>
        </div>

        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tab === "maintenance" ? "Buscar solicitações..." : "Buscar chamados..."}
          className="mt-3 w-full h-11 rounded-2xl border border-slate-200 px-3 text-sm outline-none bg-white"
        />

        <button
          onClick={() => setCreateOpen((v) => !v)}
          disabled={isSubmitting || (tab === "maintenance" ? isMaintenanceLoading : isTicketsLoading)}
          className="mt-3 w-full h-12 rounded-2xl bg-slate-900 text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {tab === "maintenance" ? "Nova solicitação" : "Novo chamado"}
        </button>

        {createOpen && (
          <div className="mt-4 bg-white border border-slate-100 rounded-3xl p-5 shadow-sm">
            {tab === "maintenance" ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    value={maintenanceForm.type || ""}
                    onChange={(e) => setMaintenanceForm((p) => ({ ...p, type: e.target.value }))}
                    placeholder="Tipo (ex.: Hidráulica)"
                    className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
                  />
                  <input
                    value={maintenanceForm.category || ""}
                    onChange={(e) => setMaintenanceForm((p) => ({ ...p, category: e.target.value }))}
                    placeholder="Categoria (ex.: Banheiro)"
                    className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
                  />
                  <select
                    value={maintenanceForm.priority || "Media"}
                    onChange={(e) => setMaintenanceForm((p) => ({ ...p, priority: e.target.value }))}
                    className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
                  >
                    <option value="Baixa">Baixa</option>
                    <option value="Media">Média</option>
                    <option value="Alta">Alta</option>
                  </select>
                </div>
                <textarea
                  value={maintenanceForm.description}
                  onChange={(e) => setMaintenanceForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Descreva o problema e, se possível, quando percebeu..."
                  className="mt-3 w-full min-h-[96px] rounded-2xl border border-slate-200 p-3 text-sm outline-none resize-none"
                />
                <div className="mt-3">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      const all = Array.from(e.target.files || []);
                      const files = all.slice(0, 5);
                      if (all.length > 5) toast.error("Envie no máximo 5 fotos por solicitação.");
                      for (const u of maintenancePreviews) URL.revokeObjectURL(u);
                      setMaintenanceFiles(files);
                      setMaintenancePreviews(files.map((f) => URL.createObjectURL(f)));
                    }}
                    className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white"
                  />
                  {maintenancePreviews.length > 0 && (
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {maintenancePreviews.map((u) => (
                        <div key={u} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                          <img src={u} alt="" className="w-full h-20 object-cover" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {tab === "all" ? (
                    <select
                      value={form.type}
                      onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
                      className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
                    >
                      <option value="support">Suporte</option>
                      <option value="billing">Financeiro</option>
                      <option value="documentation">Documentação</option>
                      <option value="general">Geral</option>
                    </select>
                  ) : (
                    <div className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-slate-50 flex items-center">
                      {tab === "billing" ? "Financeiro" : "Suporte"}
                    </div>
                  )}
                  <select
                    value={form.category}
                    onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                    className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
                  >
                    <option value="general">Geral</option>
                    <option value="documentation">Documentação</option>
                    <option value="billing">Cobrança</option>
                    <option value="technical">Técnico</option>
                  </select>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
                    className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
                  >
                    <option value="low">Baixa</option>
                    <option value="medium">Média</option>
                    <option value="high">Alta</option>
                    <option value="urgent">Urgente</option>
                  </select>
                </div>

                <input
                  value={form.subject}
                  onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))}
                  placeholder="Assunto"
                  className="mt-3 w-full h-11 rounded-2xl border border-slate-200 px-3 text-sm outline-none"
                />

                <textarea
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Descreva o problema..."
                  className="mt-3 w-full min-h-[96px] rounded-2xl border border-slate-200 p-3 text-sm outline-none resize-none"
                />
              </>
            )}

            <button
              onClick={onCreate}
              disabled={isSubmitting}
              className="mt-4 w-full h-11 rounded-xl bg-emerald-500 text-white font-semibold text-sm disabled:opacity-50"
            >
              {isSubmitting ? "Enviando..." : tab === "maintenance" ? "Solicitar manutenção" : "Abrir chamado"}
            </button>
          </div>
        )}
      </div>

      {tab !== "maintenance" && selectedTicket && (
        <section className="px-5 mt-6">
          <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[16px] font-bold text-slate-800">{selectedTicket.subject}</div>
                <div className="text-[12px] text-slate-500 mt-1">{selectedTicket.category} · {selectedTicket.type}</div>
                <div className="text-[12px] text-slate-500 mt-1">Aberto em {formatDateBR(selectedTicket.created_at)}</div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Badge variant="outline">{ticketStatusLabel(selectedTicket.status)}</Badge>
                <Badge variant="secondary">{selectedTicket.priority}</Badge>
              </div>
            </div>

            <div className="mt-3 text-sm text-slate-700 whitespace-pre-wrap">{selectedTicket.description}</div>

            <div className="mt-4 border-t pt-4">
              <div className="text-[13px] font-bold text-slate-800">Comentários</div>
              <div className="mt-3 space-y-3">
                {(selectedTicket.comments || []).map((c) => (
                  <div key={c.id} className="bg-slate-50 border border-slate-100 rounded-2xl p-3">
                    <div className="flex items-center justify-between">
                      <div className="text-[12px] font-semibold text-slate-700">{c.author_name || (c.author_type === "client" ? "Você" : "Equipe")}</div>
                      <div className="text-[11px] text-slate-500">{new Date(c.created_at).toLocaleString("pt-BR")}</div>
                    </div>
                    <div className="mt-2 text-[13px] text-slate-700 whitespace-pre-wrap">{c.content}</div>
                    {c.attachments && c.attachments.length > 0 && (
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        {c.attachments.map((u) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-slate-200 bg-white">
                            <img src={u} alt="" className="w-full h-20 object-cover" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {(selectedTicket.comments || []).length === 0 && <div className="text-[13px] text-slate-500 mt-3">Nenhum comentário ainda.</div>}
              </div>

              <div className="mt-4 flex gap-2">
                <input value={newComment} onChange={(e) => setNewComment(e.target.value)} placeholder="Escreva um comentário..." className="flex-1 h-11 rounded-2xl border border-slate-200 px-3 text-sm outline-none" />
                <button onClick={onSendComment} disabled={!newComment.trim()} className="h-11 px-4 rounded-2xl bg-emerald-500 text-white font-semibold text-sm disabled:opacity-50">
                  Enviar
                </button>
              </div>
              <div className="mt-3">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    for (const u of commentPreviews) URL.revokeObjectURL(u);
                    setCommentFiles(files);
                    setCommentPreviews(files.map((f) => URL.createObjectURL(f)));
                  }}
                  className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white"
                />
                {commentPreviews.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {commentPreviews.map((u) => (
                      <div key={u} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                        <img src={u} alt="" className="w-full h-20 object-cover" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {tab === "maintenance" && selectedMaintenance && (
        <section className="px-5 mt-6">
          <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[16px] font-bold text-slate-800">{selectedMaintenance.category || "Manutenção"}</div>
                <div className="text-[12px] text-slate-500 mt-1">{selectedMaintenance.type} · {selectedMaintenance.priority}</div>
                <div className="text-[12px] text-slate-500 mt-1">Aberto em {formatDateBR(selectedMaintenance.created_at)}</div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Badge variant="outline">{maintenanceStatusLabel(selectedMaintenance.status)}</Badge>
                <button onClick={() => setSelectedMaintenanceId(null)} className="text-[12px] font-semibold text-slate-600 hover:text-slate-900">
                  Fechar
                </button>
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between">
                {["Abertura", "Análise", "Agendamento", "Conclusão"].map((label, idx) => {
                  const current = maintenanceTimelineIndex(selectedMaintenance.status);
                  const done = idx <= current && maintenanceStatusLabel(selectedMaintenance.status) !== "Cancelado";
                  const active = idx === current && maintenanceStatusLabel(selectedMaintenance.status) !== "Cancelado";
                  return (
                    <div key={label} className="flex-1 flex flex-col items-center">
                      <div className={`w-3 h-3 rounded-full ${done ? "bg-emerald-500" : "bg-slate-200"}`} />
                      <div className={`mt-2 text-[11px] font-semibold ${active ? "text-slate-900" : "text-slate-500"}`}>{label}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 text-sm text-slate-700 whitespace-pre-wrap">{selectedMaintenance.description}</div>

            {selectedMaintenance.attachments && selectedMaintenance.attachments.length > 0 && (
              <div className="mt-4 border-t pt-4">
                <div className="text-[13px] font-bold text-slate-800">Fotos</div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {selectedMaintenance.attachments.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <img src={u} alt="" className="w-full h-24 object-cover" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="px-5 mt-6 space-y-3">
        {tab === "maintenance" ? (
          <>
            {maintenanceError && (
              <EmptyState
                icon={Wrench}
                title="Não foi possível carregar"
                message={maintenanceError}
                action={
                  <button onClick={reloadMaintenance} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold">
                    Tentar novamente
                  </button>
                }
              />
            )}

            {!maintenanceError && isMaintenanceLoading && (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full rounded-2xl" />
                <Skeleton className="h-24 w-full rounded-2xl" />
              </div>
            )}

            {!maintenanceError &&
              !isMaintenanceLoading &&
              sortedMaintenance.map((t) => (
                <div
                  key={t.id}
                  onClick={() => setSelectedMaintenanceId(t.id)}
                  className={`bg-white border rounded-2xl p-4 shadow-sm flex items-start justify-between gap-3 cursor-pointer ${selectedMaintenanceId === t.id ? "border-slate-300" : "border-slate-100"}`}
                >
                  <div>
                    <p className="text-[14px] font-bold text-slate-800">{t.category || "Manutenção"}</p>
                    <p className="text-[12px] text-slate-500 mt-1">
                      {t.type} · {t.priority} · Aberto em {formatDateBR(t.created_at)}
                    </p>
                    <p className="text-[13px] text-slate-700 mt-2 whitespace-pre-wrap">{t.description}</p>
                    {t.attachments && t.attachments.length > 0 && <p className="text-[12px] text-slate-500 mt-2">{t.attachments.length} foto(s)</p>}
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
                    {maintenanceStatusLabel(t.status)}
                  </span>
                </div>
              ))}

            {!maintenanceError && !isMaintenanceLoading && sortedMaintenance.length === 0 && (
              <div className="mt-10">
                <EmptyState
                  icon={Wrench}
                  title="Nenhuma solicitação"
                  message={query.trim() ? "Nenhuma solicitação encontrada para esta busca." : "Nenhuma solicitação de manutenção encontrada."
                  }
                />
              </div>
            )}
          </>
        ) : (
          <>
            {ticketsError && (
              <EmptyState
                icon={Wrench}
                title="Não foi possível carregar"
                message={ticketsError}
                action={
                  <button onClick={reload} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold">
                    Tentar novamente
                  </button>
                }
              />
            )}

            {!ticketsError && isTicketsLoading && (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            )}

            {!ticketsError &&
              !isTicketsLoading &&
              sorted.map((t) => (
                <div key={t.id} onClick={() => setSelectedTicketId(t.id)} className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer">
                  <div>
                    <p className="text-[14px] font-bold text-slate-800">{t.subject}</p>
                    <p className="text-[12px] text-slate-500 mt-1">
                      {t.category} · {t.type} · Aberto em {formatDateBR(t.created_at)}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
                    {ticketStatusLabel(t.status)}
                  </span>
                </div>
              ))}

            {!ticketsError && !isTicketsLoading && sorted.length === 0 && (
              <div className="mt-10">
                <EmptyState icon={Wrench} title="Nenhum chamado" message={query.trim() ? "Nenhum chamado encontrado para esta busca." : "Nenhum chamado encontrado."} />
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
