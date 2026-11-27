/**
 * DealQuickActionsGrid — Grid 2×2 de atalhos rápidos do portal.
 */
import { Link } from "react-router";
import {
  Briefcase,
  Receipt,
  Wrench,
  MessageSquareText,
  Home,
  Search,
} from "lucide-react";
import type { PortalCopy, PortalPersona, PortalQuickAction } from "../../lib/portalPersona";
import type { DealDTO } from "../../../../shared/services/deal.service";

/** Ícone de cada atalho */
const QUICK_ACTION_ICONS: Record<PortalQuickAction["key"], typeof Search> = {
  search: Search,
  properties: Briefcase,
  finance: Receipt,
  rentals: Home,
  tickets: Wrench,
  contact: MessageSquareText,
};

export interface DealQuickActionsGridProps {
  copy: PortalCopy;
  persona: PortalPersona;
  activeDeal: DealDTO;
}

export function DealQuickActionsGrid({ copy }: DealQuickActionsGridProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-base font-bold text-foreground mb-3">Acesso rápido</h2>
      <div className="grid grid-cols-2 gap-2.5">
        {copy.quickActions.map((action) => {
          const Icon = QUICK_ACTION_ICONS[action.key];
          return (
            <Link
              key={action.key}
              to={action.to}
              className="flex flex-col gap-2 rounded-xl border border-border bg-muted/40 hover:bg-muted/70 p-3.5 text-left transition-colors"
            >
              <Icon className="w-5 h-5 text-primary" />
              <span className="text-sm font-medium text-foreground leading-tight">{action.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
