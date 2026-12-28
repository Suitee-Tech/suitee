import { useEffect, useState } from 'react';
import { Loader2, MessageSquare } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { clsx } from 'clsx';
import { Button } from '../../../shared/ui/button';
import { getMediaUrl } from '../../../shared/media';
import type { DealDTO } from '../../../shared/services/deal.service';
import { portalService, type PortalOverviewLead } from '../services/portal.service';
import { usePortalContact, type PortalContactTarget } from '../hooks/usePortalContact';
import { getPortalInitials } from '../pages/PortalMessages.presentation';

export function PortalContactAvatar({
  src,
  name,
  sizeClass = 'size-11',
}: {
  src?: string;
  name: string;
  sizeClass?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolved = src ? getMediaUrl(src) : '';
  const showImage = Boolean(resolved && failedSrc !== resolved);
  return (
    <span
      className={clsx(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 font-bold text-primary-700',
        sizeClass,
      )}
    >
      {showImage ? (
        <img
          src={resolved}
          alt={name}
          onError={() => setFailedSrc(resolved)}
          className="size-full object-cover"
        />
      ) : (
        getPortalInitials(name)
      )}
    </span>
  );
}

// ─── Sub-componente local ────────────────────────────────────────────────────
interface ContactOptionProps {
  label: string;
  sublabel: string;
  avatar?: string;
  kind?: 'broker' | 'deal';
  disabled: boolean;
  onClick: () => void;
}

function ContactOption({ label, sublabel, avatar, kind = 'broker', disabled, onClick }: ContactOptionProps) {
  return (
    <Button
      variant="outline"
      disabled={disabled}
      onClick={onClick}
      className="w-full min-h-11 inline-flex items-center justify-start gap-3 rounded-xl h-auto py-2.5 whitespace-normal text-left"
    >
      {kind === 'broker' ? (
        <PortalContactAvatar src={avatar} name={label} sizeClass="size-9 text-xs" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <MessageSquare className="size-4" aria-hidden="true" />
        </span>
      )}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium leading-snug truncate">{label}</span>
        {sublabel && <span className="text-xs text-muted-foreground font-normal leading-snug truncate">{sublabel}</span>}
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
              sublabel={
                lead.recommended_property?.title
                  ? `Seu corretor · ${lead.recommended_property.title}`
                  : lead.name || 'Conversa direta com o corretor'
              }
              avatar={lead.broker_avatar}
              kind="broker"
              disabled={opening}
              onClick={() => void chooseContact({ leadId: lead.id })}
            />
          ))}

          {deals.map((deal) => {
            const hasLeadForBroker = Boolean(
              deal.broker_name &&
                leads.some(
                  (lead) =>
                    lead.broker_name &&
                    lead.broker_name.trim().toLowerCase() === deal.broker_name!.trim().toLowerCase(),
                ),
            );
            return (
              <div key={deal.id} className="space-y-2">
                {deal.broker_name && !hasLeadForBroker && (
                  <ContactOption
                    label={deal.broker_name}
                    sublabel="Seu corretor · Conversa direta"
                    avatar={deal.broker_avatar}
                    kind="broker"
                    disabled={opening}
                    onClick={() => void chooseContact({ dealId: deal.id, preferDirect: true })}
                  />
                )}
                <ContactOption
                  label={'Negociação ' + (deal.display_id || deal.id.slice(0, 8))}
                  sublabel="Conversa sobre este negócio"
                  kind="deal"
                  disabled={opening}
                  onClick={() => void chooseContact({ dealId: deal.id })}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
