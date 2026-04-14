import { useEffect, useState } from "react";
import { Link } from "react-router";
import { usePortalAuth } from "../context/PortalAuthContext";
import { portalService } from "../services/portal.service";
import { DealDTO, DealStatus, ChecklistItemDTO } from "../services/deal.service";
import {
  Bell,
  Clock,
  CheckCircle2,
  FileText,
  ChevronRight,
  CalendarDays,
  Receipt,
  Wrench,
  MessageSquareText,
  MapPin,
  Heart
} from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";

// ── Mock Data for presentation ──
const MOCK_PROPERTIES = [
  {
    id: "p1",
    image: "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&q=80&w=800",
    badge: "Novo",
    neighborhood: "Jardins",
    city: "São Paulo",
    title: "Apto 2 quartos • 75m²",
    price: "4.200",
    beds: 2,
    baths: 1,
    parking: 1
  },
  {
    id: "p2",
    image: "https://images.unsplash.com/photo-1512918728675-ed5a9ecdebfd?auto=format&fit=crop&q=80&w=800",
    badge: "Destaque",
    neighborhood: "Bela Vista",
    city: "São Paulo",
    title: "Studio moderno • 35m²",
    price: "2.100",
    beds: 1,
    baths: 1,
    parking: 0
  }
];

// ── Stage helpers ──

const STAGE_LABELS: Record<DealStatus, string> = {
  NEGOTIATION: "Em negociação",
  PROPOSAL: "Proposta enviada",
  ANALYSIS: "Análise de crédito",
  CONTRACT: "Aguardando assinatura do contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Cancelado",
};

const STAGE_ORDER: DealStatus[] = [
  "NEGOTIATION",
  "PROPOSAL",
  "ANALYSIS",
  "CONTRACT",
  "CONVERTED",
];

function getStageProgress(status: DealStatus) {
  const idx = STAGE_ORDER.indexOf(status);
  if (idx < 0) return { current: 0, total: STAGE_ORDER.length, pct: 0 };
  return {
    current: idx + 1,
    total: STAGE_ORDER.length,
    pct: Math.round(((idx + 1) / STAGE_ORDER.length) * 100),
  };
}

// ── Component ──

export function PortalDashboard() {
  const { user } = usePortalAuth();
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const data = await portalService.getDeals();
        setDeals(Array.isArray(data) ? data : []);
      } catch {
        toast.error("Não foi possível carregar seus negócios.");
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const firstName = user?.name?.split(" ")[0] || "Lucas";
  // Always show the active deal UI for the presentation
  const activeDeal = deals.find(
    (d) => d.status !== "CONVERTED" && d.status !== "CANCELLED"
  ) || { id: "mock", status: "CONTRACT", type: "RENT" } as any;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-emerald-200 border-t-emerald-600 rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground">Carregando...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <Toaster position="top-center" richColors />

      {/* Header */}
      <header className="px-5 pt-8 pb-6 flex items-start justify-between">
        <div>
          <h1 className="text-[28px] font-bold text-emerald-600 leading-tight tracking-tight">
            Olá {firstName},
          </h1>
          <p className="text-[28px] font-bold text-emerald-600 leading-tight tracking-tight">
            seu novo lar está quase pronto.
          </p>
        </div>
        <button className="relative p-2 rounded-full mt-1">
          <Bell className="w-6 h-6 text-slate-700" />
          <span className="absolute top-1.5 right-2 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-[#fafafa]">
            2
          </span>
        </button>
      </header>

      {/* Hero deal card */}
      <section className="px-5">
        <div className="bg-white rounded-3xl border border-slate-100 overflow-hidden shadow-sm">
          {/* Image */}
          <div className="relative h-48 bg-slate-200">
            <img 
              src="https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&q=80&w=800" 
              alt="Imóvel" 
              className="w-full h-full object-cover"
            />
            <div className="absolute top-4 left-4">
              <span className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur-sm rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Em andamento
              </span>
            </div>
          </div>

          <div className="p-5">
            <div className="mb-4">
              <h3 className="text-lg font-bold text-slate-800">Rua das Flores, 142, Apto 32</h3>
              <p className="text-sm text-slate-500 mt-0.5">Vila Madalena, SP</p>
            </div>

            <div className="bg-slate-50 rounded-2xl p-4 mb-5">
              <p className="text-[11px] text-slate-500 font-medium mb-1">Etapa atual</p>
              <p className="text-sm font-bold text-slate-800">Aguardando assinatura do contrato</p>
            </div>

            <div className="mb-6">
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-2">
                <div className="h-full bg-emerald-500 rounded-full w-[60%]" />
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                Etapa 3 de 6 — 60% concluído
              </p>
            </div>

            <Link 
              to={`/portal/deals/${activeDeal.id}`}
              className="w-full flex items-center justify-center gap-2 py-3.5 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-xl text-sm transition-colors"
            >
              <FileText className="w-4 h-4" />
              Assinar contrato
            </Link>
          </div>
        </div>
      </section>

      {/* Reminders */}
      <section className="px-5 mt-8">
        <h2 className="text-[17px] font-bold text-slate-800 mb-4">
          Lembretes
        </h2>
        <div className="space-y-3">
          <Link to="/portal/finance" className="flex items-center justify-between bg-white rounded-2xl border border-slate-100 p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-slate-400" />
              <span className="text-sm font-medium text-slate-700">Boleto vence em 3 dias — R$ 2.800</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-300" />
          </Link>
          
          <div className="flex items-center justify-between bg-white rounded-2xl border border-slate-100 p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-slate-400" />
              <span className="text-sm font-medium text-slate-700">Visita confirmada — Amanhã às 15h</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-300" />
          </div>

          <Link to={`/portal/deals/${activeDeal.id}`} className="flex items-center justify-between bg-white rounded-2xl border border-slate-100 p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <FileText className="w-5 h-5 text-slate-400" />
              <span className="text-sm font-medium text-slate-700">Contrato disponível para assinatura</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-300" />
          </Link>
        </div>
      </section>

      {/* Quick access */}
      <section className="px-5 mt-8">
        <h2 className="text-[17px] font-bold text-slate-800 mb-4">
          Acesso rápido
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <button className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <CalendarDays className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Agendar visita</span>
          </button>
          <Link to="/portal/finance" className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <Receipt className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Meus boletos</span>
          </Link>
          <button className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <Wrench className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Chamado</span>
          </button>
          <button className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <MessageSquareText className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Falar com IA</span>
          </button>
        </div>
      </section>

      {/* Suggested Properties */}
      <section className="px-5 mt-10">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[17px] font-bold text-slate-800">
            Selecionados para você
          </h2>
          <button className="text-sm font-medium text-emerald-500">Ver todos</button>
        </div>
        
        <div className="flex gap-4 overflow-x-auto pb-4 -mx-5 px-5 snap-x">
          {MOCK_PROPERTIES.map(prop => (
            <div key={prop.id} className="min-w-[240px] w-[240px] bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden snap-start">
              <div className="relative h-32">
                <img src={prop.image} alt={prop.title} className="w-full h-full object-cover" />
                <span className="absolute top-2 left-2 bg-white/90 backdrop-blur-sm px-2 py-1 rounded text-[10px] font-bold text-slate-700">
                  {prop.badge}
                </span>
                <button className="absolute top-2 right-2 w-7 h-7 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center">
                  <Heart className="w-3.5 h-3.5 text-slate-400" />
                </button>
              </div>
              <div className="p-3">
                <p className="text-[10px] text-slate-500 mb-1">{prop.neighborhood} · {prop.city}</p>
                <h4 className="text-sm font-bold text-slate-800 mb-1 truncate">{prop.title}</h4>
                <p className="text-sm font-bold text-slate-800 mb-3">R$ {prop.price}<span className="text-[10px] font-normal text-slate-500">/mês</span></p>
                <div className="flex items-center gap-3 text-[11px] text-slate-500 font-medium">
                  <span className="flex items-center gap-1">🛏 {prop.beds}</span>
                  <span className="flex items-center gap-1">🚿 {prop.baths}</span>
                  <span className="flex items-center gap-1">🚗 {prop.parking}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

    </div>
  );
}
