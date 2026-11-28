import { useMemo, useState } from "react";
import { ChevronDown, Home, MessagesSquare } from "lucide-react";
import type { DealDTO } from "../../../shared/services/deal.service";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../../shared/ui/dialog";
import type { PortalOverviewLead } from "../services/portal.service";
import {
  dealForLead,
  effectiveLeadStatus,
  leadStatusLabel,
} from "../lib/portalRelationship";
import { DEAL_STAGE_LABELS, DEAL_TYPE_LABELS } from "../lib/portalLabels";
import { DealRow, LeadRow } from "./SwitcherRows";

interface RelationshipSwitcherProps {
  deals: DealDTO[];
  leads: PortalOverviewLead[];
  activeDealId?: string | null;
  activeLeadId?: string | null;
  onSelectDeal: (id: string) => void;
  onSelectLead: (id: string) => void;
  title?: string;
}

/**
 * Seletor único de relações: negócios e atendimentos, com imobiliária,
 * imóvel, etapa e papel. Substitui o antigo seletor que mostrava apenas
 * "Transação #..." e não dava acesso aos leads quando havia um negócio ativo.
 */
export function RelationshipSwitcher({
  deals,
  leads,
  activeDealId,
  activeLeadId,
  onSelectDeal,
  onSelectLead,
  title = "Minhas relações",
}: RelationshipSwitcherProps) {
  const [open, setOpen] = useState(false);
  const leadIdsWithDeal = useMemo(
    () => new Set(leads.filter((lead) => dealForLead(lead, deals)).map((lead) => lead.id)),
    [deals, leads],
  );
  const standaloneLeads = useMemo(
    () => leads.filter((lead) => !leadIdsWithDeal.has(lead.id)),
    [leadIdsWithDeal, leads],
  );
  const activeDeal = deals.find((deal) => deal.id === activeDealId);
  const activeLead = leads.find((lead) => lead.id === activeLeadId);
  const count = deals.length + standaloneLeads.length;
  const label = activeDeal
    ? (DEAL_TYPE_LABELS[activeDeal.type] ?? "Negócio") + " · " + (DEAL_STAGE_LABELS[activeDeal.status] || activeDeal.status)
    : activeLead
      ? "Atendimento · " + leadStatusLabel(effectiveLeadStatus(activeLead))
      : count > 0
        ? count + " " + (count === 1 ? "relação" : "relações")
        : "Minhas relações";

  if (count === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={`${title}: ${label}`}
      >
        <MessagesSquare className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate">{label}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-lg max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-6 py-2">
            {deals.length > 0 ? (
              <section>
                <h3 className="mb-2 text-caption font-bold uppercase tracking-wide text-muted-foreground">
                  Negócios em andamento
                </h3>
                <div className="space-y-2">
                  {deals.map((deal) => (
                    <DealRow
                      key={deal.id}
                      deal={deal}
                      selected={deal.id === activeDealId}
                      onSelect={() => {
                        onSelectDeal(deal.id);
                        setOpen(false);
                      }}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            {standaloneLeads.length > 0 ? (
              <section>
                <h3 className="mb-2 text-caption font-bold uppercase tracking-wide text-muted-foreground">
                  Atendimentos
                </h3>
                <div className="space-y-2">
                  {standaloneLeads.map((lead) => (
                    <LeadRow
                      key={lead.id}
                      lead={lead}
                      selected={lead.id === activeLeadId}
                      onSelect={() => {
                        onSelectLead(lead.id);
                        setOpen(false);
                      }}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            {count === 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Home className="size-4" aria-hidden="true" /> Nenhuma relação ativa no momento.
              </p>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
