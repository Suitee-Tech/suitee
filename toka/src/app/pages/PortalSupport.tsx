import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Phone, Mail, MessageCircle, Info, ChevronRight } from "lucide-react";
import { portalService } from "../services/portal.service";
import { DealDTO } from "../services/deal.service";
import { Skeleton } from "../components/ui/skeleton";
import { Button } from "../components/ui/button";
import { usePortalDeals } from "../context/PortalDealsContext";
import { DealSwitcher } from "../components/portal/DealSwitcher";

export function PortalSupport() {
  const [deal, setDeal] = useState<DealDTO | null>(null);
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId } = usePortalDeals();
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    if (!activeDeal?.id) {
      setDeal(null);
      return;
    }
    setLoadingDetail(true);
    portalService
      .getDealById(activeDeal.id)
      .then((d) => setDeal(d as DealDTO))
      .catch(() => setDeal(null))
      .finally(() => setLoadingDetail(false));
  }, [activeDeal?.id]);

  if (isLoading || loadingDetail) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Suporte</h1>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-32 w-full rounded-3xl" />
          <Skeleton className="h-48 w-full rounded-3xl mt-4" />
        </div>
      </div>
    );
  }

  // Fallback to generic support info if no broker is assigned in the deal
  const brokerName = "Equipe Toca";
  const brokerPhone = "0800 123 4567";
  const brokerEmail = "suporte@toca.com.br";
  const whatsappUrl = `https://wa.me/5511999999999`;

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Suporte</h1>

      {deals.length > 1 && (
        <div className="mb-5">
          <DealSwitcher deals={deals} activeDealId={activeDealId} onSelect={setActiveDealId} title="Selecionar transação (suporte)" />
        </div>
      )}

      <div className="bg-emerald-50 border border-emerald-100 rounded-3xl p-6 shadow-sm mb-6">
        <h2 className="text-[16px] font-bold text-emerald-900 mb-1">Seu Corretor</h2>
        <p className="text-[14px] text-emerald-700 mb-6">
          {brokerName} está acompanhando seu processo. Entre em contato pelos canais abaixo:
        </p>

        <div className="grid grid-cols-3 gap-3">
          <a href={`tel:${brokerPhone}`} className="flex flex-col items-center justify-center gap-2 p-3 bg-white rounded-2xl border border-emerald-100 hover:border-emerald-200 transition-colors shadow-sm">
            <div className="w-10 h-10 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
              <Phone className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-bold text-slate-700">Ligar</span>
          </a>
          
          <a href={`mailto:${brokerEmail}`} className="flex flex-col items-center justify-center gap-2 p-3 bg-white rounded-2xl border border-emerald-100 hover:border-emerald-200 transition-colors shadow-sm">
            <div className="w-10 h-10 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
              <Mail className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-bold text-slate-700">E-mail</span>
          </a>
          
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center gap-2 p-3 bg-emerald-500 rounded-2xl border border-emerald-600 hover:bg-emerald-600 transition-colors shadow-sm">
            <div className="w-10 h-10 rounded-full bg-emerald-400 flex items-center justify-center text-white">
              <MessageCircle className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-bold text-white">WhatsApp</span>
          </a>
        </div>
      </div>

      <div className="bg-white border border-slate-100 rounded-3xl shadow-sm mb-6 overflow-hidden">
        <div className="p-5 border-b border-slate-50">
          <h2 className="text-[15px] font-bold text-slate-800">Precisa de manutenção?</h2>
          <p className="text-[13px] text-slate-500 mt-1">Abra um chamado para reparos no seu imóvel.</p>
        </div>
        <div className="p-5 bg-slate-50">
          <Button asChild className="w-full h-11 rounded-xl text-[14px] font-bold">
            <Link to="/portal/chamados">
              Abrir Chamado <ChevronRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
        </div>
      </div>

      <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm">
        <h2 className="text-[15px] font-bold text-slate-800 mb-4 flex items-center gap-2">
          <Info className="w-5 h-5 text-emerald-500" />
          Dúvidas Frequentes
        </h2>
        
        <div className="divide-y divide-slate-100">
          <div className="py-3">
            <p className="text-[13px] font-bold text-slate-700">Como acompanho a aprovação do meu crédito?</p>
            <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
              Você será notificado por e-mail e através do app na aba "Notificações" assim que houver qualquer atualização na análise de crédito.
            </p>
          </div>
          <div className="py-3">
            <p className="text-[13px] font-bold text-slate-700">Como funciona a assinatura do contrato?</p>
            <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
              O contrato será enviado para o seu e-mail através da nossa plataforma de assinatura digital. O processo é 100% online.
            </p>
          </div>
          <div className="py-3">
            <p className="text-[13px] font-bold text-slate-700">Como solicito uma nova visita?</p>
            <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
              Vá até a aba "Buscar" ou diretamente no detalhe do imóvel na página inicial e clique em "Agendar visita".
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
