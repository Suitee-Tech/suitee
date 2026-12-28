import { useEffect, useMemo, useState } from "react";
import { usePortalContact } from "../hooks/usePortalContact";
import { Link } from "react-router";
import { ChevronRight, Info, MessageCircle } from "lucide-react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/skeleton";
import { DealSwitcher } from "../components/DealSwitcher";
import { usePortalDeals } from "../context/PortalDealsContext";
import { usePortalPersona } from "../hooks/usePortalPersona";
import { portalService, type PortalOverviewLead } from "../services/portal.service";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";

export function PortalSupport() {
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId } = usePortalDeals();
  const [overviewLeads, setOverviewLeads] = useState<PortalOverviewLead[]>([]);
  // Suporte por persona: manutenção só é fluxo de locação e a resposta sobre
  // visita muda de lado — quem anuncia não "agenda visita" ao próprio imóvel.
  const { persona, copy } = usePortalPersona();
  const isRentJourney = persona.isRent || persona.actor === "tenant" || persona.actor === "landlord";
  const visitFaq = copy.visits.canSchedule
    ? `Vá até a aba "${copy.propertiesNavLabel}" ou abra o imóvel desejado e toque em "${copy.propertyVisitCta ?? "Solicitar visita"}". Você também pode combinar pelo chat com o corretor.`
    : "As visitas ao seu imóvel são agendadas pela imobiliária com os interessados. Acompanhe os horários em \"Sua jornada\" — você não precisa agendar nada.";

  const { openContact, opening } = usePortalContact();

  useEffect(() => {
    let cancelled = false;
    portalService
      .getOverview()
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setOverviewLeads(list);
      })
      .catch(() => {
        // Best-effort: se falhar, cai no canal do negócio ou seletor.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const brokerLeadId = useMemo(() => {
    const mine = (activeDeal?.parties ?? []).find((p) => p.id === activeDeal?.my_party_id);
    if (mine?.lead_id) return mine.lead_id;
    if (activeDeal?.tenant_id) {
      const sameTenant = overviewLeads.find((l) => l.tenant_id === activeDeal.tenant_id && l.id);
      if (sameTenant?.id) return sameTenant.id;
    }
    return overviewLeads[0]?.id || undefined;
  }, [activeDeal?.my_party_id, activeDeal?.parties, activeDeal?.tenant_id, overviewLeads]);

  if (isLoading) {
    return (
      <PortalPage width="xl" className="px-5">
        <PortalPageHeader title="Suporte" className="-mx-5" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-32 w-full rounded-3xl" />
          <Skeleton className="h-48 w-full rounded-3xl mt-4" />
        </div>
      </PortalPage>
    );
  }

  return (
    <PortalPage width="xl" className="px-5">
      <PortalPageHeader title="Suporte" className="-mx-5" />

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

      <div className="rounded-2xl border border-primary/15 bg-primary/[0.08] p-5 shadow-sm mb-5">
        <h2 className="text-base font-bold text-primary mb-1">Fale com a imobiliária</h2>
        <p className="text-sm text-primary/80 mb-4">Converse com a equipe responsável pelo seu atendimento.</p>
        <Button
          disabled={opening}
          onClick={() => void openContact({ leadId: brokerLeadId, dealId: activeDeal?.id, preferDirect: true })}
          className="w-full h-11 rounded-xl"
        >
          <MessageCircle className="size-4 mr-2" /> {opening ? 'Abrindo conversa…' : 'Falar com o corretor'}
        </Button>
      </div>

      {isRentJourney && (
        <div className="rounded-2xl border border-border bg-card shadow-sm mb-5 overflow-hidden">
          <div className="p-5 border-b border-border/50">
            <h2 className="text-sm font-bold text-foreground">{copy.ticketsTitle}</h2>
            <p className="text-sm text-muted-foreground leading-relaxed mt-1">
              {persona.actor === "landlord"
                ? "Registre e acompanhe reparos do imóvel que está alugado."
                : "Abra um chamado para reparos no imóvel que você aluga."}
            </p>
          </div>
          <div className="p-5 bg-muted/40">
            <Button asChild className="w-full h-11 rounded-xl text-sm font-bold">
              <Link to="/portal/chamados">
                Abrir Chamado <ChevronRight className="w-4 h-4 ml-1" />
              </Link>
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="text-sm font-bold text-foreground mb-4 flex items-center gap-2">
          <Info className="w-4 h-4 text-status-ok" />
          Dúvidas Frequentes
        </h2>

        <div className="divide-y divide-border">
          {!persona.isOwnerSide && (
            <div className="py-3">
              <p className="text-sm font-semibold text-foreground">Como acompanho a aprovação do meu crédito?</p>
              <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                Você será notificado por e-mail e através do app no ícone de &quot;Notificações&quot; no topo do portal assim que houver qualquer atualização na
                análise de crédito.
              </p>
            </div>
          )}
          <div className="py-3">
            <p className="text-sm font-semibold text-foreground">Como funciona a assinatura do contrato?</p>
            <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
              O contrato será enviado para o seu e-mail através da nossa plataforma de assinatura digital. O processo é 100% online.
            </p>
          </div>
          <div className="py-3">
            <p className="text-sm font-semibold text-foreground">
              {copy.visits.canSchedule ? "Como solicito uma nova visita?" : "Como funcionam as visitas ao meu imóvel?"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{visitFaq}</p>
          </div>
        </div>
      </div>
    </PortalPage>
  );
}
