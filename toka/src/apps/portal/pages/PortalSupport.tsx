import { Link } from "react-router";
import { ChevronRight, Info, Mail, MessageCircle, Phone } from "lucide-react";
import { Button } from "../../../app/components/ui/button";
import { Skeleton } from "../../../app/components/ui/skeleton";
import { DealSwitcher } from "../../../app/components/portal/DealSwitcher";
import { usePortalDeals } from "../context/PortalDealsContext";

export function PortalSupport() {
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId } = usePortalDeals();

  if (isLoading) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
        <h1 className="text-section font-bold text-foreground tracking-tight mb-6">Suporte</h1>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-32 w-full rounded-3xl" />
          <Skeleton className="h-48 w-full rounded-3xl mt-4" />
        </div>
      </div>
    );
  }

  void activeDeal;

  const brokerName = "Equipe Toca";
  const brokerPhone = "0800 123 4567";
  const brokerEmail = "suporte@toca.com.br";
  const whatsappUrl = `https://wa.me/5511999999999`;

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-section font-bold text-foreground tracking-tight mb-6">Suporte</h1>

      {deals.length > 1 && (
        <div className="mb-5">
          <DealSwitcher
            deals={deals}
            activeDealId={activeDealId}
            onSelect={setActiveDealId}
            title="Selecionar transação (suporte)"
          />
        </div>
      )}

      <div className="bg-status-ok-soft border border-status-ok/20 rounded-3xl p-6 shadow-sm mb-6">
        <h2 className="text-[16px] font-bold text-status-ok mb-1">Seu Corretor</h2>
        <p className="text-[14px] text-status-ok mb-6">{brokerName} está acompanhando seu processo. Entre em contato pelos canais abaixo:</p>

        <div className="grid grid-cols-3 gap-3">
          <a
            href={`tel:${brokerPhone}`}
            className="flex flex-col items-center justify-center gap-2 p-3 bg-card rounded-2xl border border-status-ok/20 hover:border-status-ok/30 transition-colors shadow-sm"
          >
            <div className="w-10 h-10 rounded-full bg-status-ok-soft flex items-center justify-center text-status-ok">
              <Phone className="w-5 h-5" />
            </div>
            <span className="text-caption font-bold text-foreground/80">Ligar</span>
          </a>

          <a
            href={`mailto:${brokerEmail}`}
            className="flex flex-col items-center justify-center gap-2 p-3 bg-card rounded-2xl border border-status-ok/20 hover:border-status-ok/30 transition-colors shadow-sm"
          >
            <div className="w-10 h-10 rounded-full bg-status-ok-soft flex items-center justify-center text-status-ok">
              <Mail className="w-5 h-5" />
            </div>
            <span className="text-caption font-bold text-foreground/80">E-mail</span>
          </a>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-col items-center justify-center gap-2 p-3 bg-status-ok rounded-2xl border border-status-ok hover:bg-status-ok/90 transition-colors shadow-sm"
          >
            <div className="w-10 h-10 rounded-full bg-status-ok/80 flex items-center justify-center text-white">
              <MessageCircle className="w-5 h-5" />
            </div>
            <span className="text-caption font-bold text-white">WhatsApp</span>
          </a>
        </div>
      </div>

      <div className="bg-card border border-border rounded-3xl shadow-sm mb-6 overflow-hidden">
        <div className="p-5 border-b border-border/50">
          <h2 className="text-title font-bold text-foreground">Precisa de manutenção?</h2>
          <p className="text-label text-muted-foreground mt-1">Abra um chamado para reparos no seu imóvel.</p>
        </div>
        <div className="p-5 bg-muted/50">
          <Button asChild className="w-full h-11 rounded-xl text-[14px] font-bold">
            <Link to="/portal/chamados">
              Abrir Chamado <ChevronRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
        </div>
      </div>

      <div className="bg-card border border-border rounded-3xl p-5 shadow-sm">
        <h2 className="text-title font-bold text-foreground mb-4 flex items-center gap-2">
          <Info className="w-5 h-5 text-status-ok" />
          Dúvidas Frequentes
        </h2>

        <div className="divide-y divide-border">
          <div className="py-3">
            <p className="text-label font-bold text-foreground/80">Como acompanho a aprovação do meu crédito?</p>
            <p className="text-label text-muted-foreground mt-1 leading-relaxed">
              Você será notificado por e-mail e através do app na aba &quot;Notificações&quot; assim que houver qualquer atualização na
              análise de crédito.
            </p>
          </div>
          <div className="py-3">
            <p className="text-label font-bold text-foreground/80">Como funciona a assinatura do contrato?</p>
            <p className="text-label text-muted-foreground mt-1 leading-relaxed">
              O contrato será enviado para o seu e-mail através da nossa plataforma de assinatura digital. O processo é 100% online.
            </p>
          </div>
          <div className="py-3">
            <p className="text-label font-bold text-foreground/80">Como solicito uma nova visita?</p>
            <p className="text-label text-muted-foreground mt-1 leading-relaxed">
              Vá até a aba &quot;Buscar&quot; ou diretamente no detalhe do imóvel na página inicial e clique em &quot;Agendar visita&quot;.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
