import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, Plus, Wrench } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/skeleton";
import { toast } from "sonner";
import { DealDTO } from "../services/deal.service";
import { CreateMaintenanceTicketRequest, portalService, PortalMaintenanceTicket } from "../services/portal.service";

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
  const [tickets, setTickets] = useState<PortalMaintenanceTicket[]>([]);
  const [activeDeal, setActiveDeal] = useState<DealDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState<CreateMaintenanceTicketRequest>({
    type: "Manutenção",
    category: "Geral",
    priority: "Media",
    description: "",
  });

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
        const t = await portalService.getDealMaintenance(dealId);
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

  const onCreate = async () => {
    if (!dealId) return;
    if (!form.description.trim()) {
      toast.error("Descreva o problema para abrir o chamado.");
      return;
    }
    setIsCreating(true);
    try {
      await portalService.createDealMaintenance(dealId, {
        type: form.type,
        category: form.category,
        priority: form.priority,
        description: form.description,
      });
      toast.success("Chamado aberto com sucesso!");
      setForm((prev) => ({ ...prev, description: "" }));
      await reload();
    } catch {
      toast.error("Não foi possível abrir o chamado.");
    } finally {
      setIsCreating(false);
    }
  };

  const sorted = useMemo(() => [...tickets].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)), [tickets]);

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
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
              >
                <option value="Geral">Geral</option>
                <option value="Hidráulica">Hidráulica</option>
                <option value="Elétrica">Elétrica</option>
                <option value="Estrutural">Estrutural</option>
              </select>
              <select
                value={form.priority}
                onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
                className="h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 bg-white"
              >
                <option value="Baixa">Baixa</option>
                <option value="Media">Média</option>
                <option value="Alta">Alta</option>
              </select>
            </div>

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

      <section className="px-5 mt-6 space-y-3">
        {sorted.map((t) => (
          <div key={t.id} className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-[14px] font-bold text-slate-800">{t.description}</p>
              <p className="text-[12px] text-slate-500 mt-1">
                {t.category} · Aberto em {formatDateBR(t.created_at)}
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

