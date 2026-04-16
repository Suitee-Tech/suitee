import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, Plus, Wrench } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/skeleton";
import { toast } from "sonner";
import { Badge } from "../components/ui/badge";
import { DealDTO } from "../services/deal.service";
import { portalService, type CreateTicketRequest, type PortalTicket } from "../services/portal.service";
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
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const [tickets, setTickets] = useState<PortalTicket[]>([]);
  const [activeDeal, setActiveDeal] = useState<DealDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [tab, setTab] = useState<"all" | "support" | "maintenance" | "billing">("all");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<PortalTicket | null>(null);
  const [newComment, setNewComment] = useState("");
  const [form, setForm] = useState<CreateTicketRequest>({
    type: "support",
    category: "general",
    priority: "medium",
    subject: "",
    description: "",
  });
  const { onMessage } = usePortalWebSocket();

  useEffect(() => {
    (async () => {
      try {
        const d = await portalService.getDeals();
        const list = Array.isArray(d) ? d : [];
        setDeals(list);
        const open = list.find((x) => x.status !== "CONVERTED" && x.status !== "CANCELLED") || list[0] || null;
        setActiveDeal(open);
      } catch {
        toast.error("Não foi possível carregar seus negócios.");
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const dealId = activeDeal?.id;

  const reload = async () => {
      if (!dealId) return;
      try {
        const t = await portalService.getDealTickets(dealId);
        setTickets(Array.isArray(t) ? t : []);
      } catch {
        toast.error("Erro ao carregar chamados.");
        setTickets([]);
      }
    };

  useEffect(() => {
    if (!dealId) return;
    reload();
  }, [dealId]);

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
    if (!selectedTicketId) {
      setSelectedTicket(null);
      return;
    }
    portalService.getTicketById(selectedTicketId).then(setSelectedTicket).catch(() => setSelectedTicket(null));
  }, [selectedTicketId]);

  const onCreate = async () => {
    if (!dealId) return;
    if (!form.subject.trim() || !form.description.trim()) {
      toast.error("Preencha assunto e descrição para abrir o chamado.");
      return;
    }
    setIsCreating(true);
    try {
      const created = await portalService.createDealTicket(dealId, form);
      toast.success("Chamado aberto com sucesso!");
      setForm((prev) => ({ ...prev, subject: "", description: "" }));
      await reload();
      setSelectedTicketId(created.id);
    } catch {
      toast.error("Não foi possível abrir o chamado.");
    } finally {
      setIsCreating(false);
    }
  };

  const filtered = useMemo(() => {
    const byType = (t: PortalTicket) => {
      if (tab === "all") return true;
      if (tab === "billing") return t.type === "billing";
      return t.type === tab;
    };
    return tickets.filter(byType);
  }, [tickets, tab]);

  const sorted = useMemo(() => [...filtered].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)), [filtered]);

  const onSendComment = async () => {
    if (!selectedTicketId) return;
    if (!newComment.trim()) return;
    try {
      await portalService.addTicketComment(selectedTicketId, newComment.trim());
      setNewComment("");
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
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">Chamados</h1>
      </header>

      <div className="px-5 mt-2">
        <div className="flex gap-2 overflow-auto pb-2">
          <button onClick={() => setTab("all")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "all" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>Todos</button>
          <button onClick={() => setTab("support")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "support" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>Suporte</button>
          <button onClick={() => setTab("maintenance")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "maintenance" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>Manutenção</button>
          <button onClick={() => setTab("billing")} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === "billing" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"}`}>Financeiro</button>
        </div>

        <button
          onClick={() => setIsCreating((v) => !v)}
          className="w-full h-12 rounded-2xl bg-slate-900 text-white font-semibold text-sm flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" />
          Novo chamado
        </button>

        {isCreating && (
          <div className="mt-4 bg-white border border-slate-100 rounded-3xl p-5 shadow-sm">
            <div className="grid grid-cols-2 gap-3">
              <select
                value={form.type}
                onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
                className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
              >
                <option value="support">Suporte</option>
                <option value="maintenance">Manutenção</option>
                <option value="billing">Financeiro</option>
                <option value="documentation">Documentação</option>
                <option value="general">Geral</option>
              </select>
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
              <select value={form.priority} onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))} className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white">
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

            <button
              onClick={onCreate}
              disabled={isCreating}
              className="mt-4 w-full h-11 rounded-xl bg-emerald-500 text-white font-semibold text-sm disabled:opacity-50"
            >
              Abrir chamado
            </button>
          </div>
        )}
      </div>

      {selectedTicket && (
        <section className="px-5 mt-6">
          <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[16px] font-bold text-slate-800">{selectedTicket.subject}</div>
                <div className="text-[12px] text-slate-500 mt-1">{selectedTicket.category} · {selectedTicket.type}</div>
                <div className="text-[12px] text-slate-500 mt-1">Aberto em {formatDateBR(selectedTicket.created_at)}</div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Badge variant="outline">{selectedTicket.status}</Badge>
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
            </div>
          </div>
        </section>
      )}

      <section className="px-5 mt-6 space-y-3">
        {sorted.map((t) => (
          <div key={t.id} onClick={() => setSelectedTicketId(t.id)} className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer">
            <div>
              <p className="text-[14px] font-bold text-slate-800">{t.subject}</p>
              <p className="text-[12px] text-slate-500 mt-1">
                {t.category} · {t.type} · Aberto em {formatDateBR(t.created_at)}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
              {t.status}
            </span>
          </div>
        ))}

        {sorted.length === 0 && (
            <div className="mt-10">
              <EmptyState
                icon={Wrench}
                title="Nenhum chamado"
                message="Nenhum chamado encontrado."
              />
            </div>
          )}
      </section>
    </div>
  );
}
