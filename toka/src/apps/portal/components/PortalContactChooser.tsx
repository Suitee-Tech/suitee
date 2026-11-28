import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { Button } from '../../../shared/ui/button';
import type { DealDTO } from '../../../shared/services/deal.service';
import { portalService, type PortalOverviewLead } from '../services/portal.service';
import { usePortalContact, type PortalContactTarget } from '../hooks/usePortalContact';

// ─── Sub-componente local ────────────────────────────────────────────────────
interface ContactOptionProps {
  label: string;
  sublabel: string;
  disabled: boolean;
  onClick: () => void;
}

function ContactOption({ label, sublabel, disabled, onClick }: ContactOptionProps) {
  return (
    <Button
      variant="outline"
      disabled={disabled}
      onClick={onClick}
      className="w-full min-h-11 inline-flex items-start justify-start gap-2 rounded-xl h-auto whitespace-normal text-left"
    >
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium leading-snug">{label}</span>
        {sublabel && <span className="text-xs text-muted-foreground font-normal leading-snug">{sublabel}</span>}
      </span>
    </Button>
  );
}

// ─── Componente principal ────────────────────────────────────────────────────
export function PortalContactChooser({ onOpened }: { onOpened?: () => void }) {
  const [params] = useSearchParams();
  const [expanded, setExpanded] = useState(params.get('contact') === '1');
  const [leads, setLeads] = useState<PortalOverviewLead[]>([]);
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { openContact, opening } = usePortalContact();

  const chooseContact = async (target: PortalContactTarget) => {
    if (await openContact(target)) {
      setExpanded(false);
      onOpened?.();
    }
  };

  useEffect(() => { setExpanded(params.get('contact') === '1'); }, [params]);

  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    Promise.allSettled([portalService.getOverview(), portalService.getDeals()]).then(([leadResult, dealResult]) => {
      if (cancelled) return;
      setLeads(leadResult.status === 'fulfilled' && Array.isArray(leadResult.value) ? leadResult.value : []);
      setDeals(dealResult.status === 'fulfilled' && Array.isArray(dealResult.value) ? dealResult.value as DealDTO[] : []);
      setError(leadResult.status === 'rejected' || dealResult.status === 'rejected');
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [expanded, attempt]);

  return (
    <div className="border-b border-border p-4 space-y-3">
      <Button
        variant="outline"
        className="w-full min-h-11 inline-flex items-center justify-center rounded-xl"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
      >
        Falar com a imobiliária
      </Button>

      {expanded && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Escolha o atendimento para abrir a conversa.</p>

          {loading && (
            <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground py-2">
              <Loader2 className="size-4 animate-spin shrink-0" aria-hidden="true" />
              Carregando atendimentos…
            </div>
          )}

          {error && (
            <div role="alert" className="text-sm text-muted-foreground">
              Não foi possível carregar todos os atendimentos.{' '}
              <Button
                variant="ghost"
                className="h-auto px-1 py-0 text-sm rounded-xl"
                onClick={() => setAttempt(attempt + 1)}
              >
                Tentar novamente
              </Button>
            </div>
          )}

          {!loading && !error && !leads.length && !deals.length && (
            <p className="text-sm text-muted-foreground">
              Nenhum atendimento vinculado à sua conta. As conversas já iniciadas pela equipe continuam na lista abaixo.
            </p>
          )}

          {leads.map((lead) => (
            <ContactOption
              key={lead.id}
              label={lead.broker_name || 'Equipe da imobiliária'}
              sublabel={lead.recommended_property?.title || lead.name || 'Atendimento'}
              disabled={opening}
              onClick={() => void chooseContact({ leadId: lead.id })}
            />
          ))}

          {deals.map((deal) => (
            <ContactOption
              key={deal.id}
              label={'Negociação ' + (deal.display_id || deal.id.slice(0, 8))}
              sublabel="Conversa sobre este negócio"
              disabled={opening}
              onClick={() => void chooseContact({ dealId: deal.id })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
