/**
 * LeadQuickActionsGrid — Grid 2×2 de atalhos rápidos para a persona Lead.
 */
import { Link } from "react-router";
import { Search, Briefcase, Receipt, Home, Wrench, MessageSquareText } from "lucide-react";
import type { PortalCopy, PortalQuickAction } from "../../lib/portalPersona";

/** Ícone de cada atalho */
const QUICK_ACTION_ICONS: Record<PortalQuickAction["key"], typeof Search> = {
  search: Search,
  properties: Briefcase,
  finance: Receipt,
  rentals: Home,
  tickets: Wrench,
  contact: MessageSquareText,
};

export interface LeadQuickActionsGridProps {
  copy: PortalCopy;
}

export function LeadQuickActionsGrid({ copy }: LeadQuickActionsGridProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-base font-bold text-foreground mb-4">Acesso rápido</h2>
      <div className="grid grid-cols-2 gap-3">
        {copy.quickActions.map((action) => {
          const Icon = QUICK_ACTION_ICONS[action.key];
          return (
            <Link
              key={action.key}
              to={action.to}
              className="flex flex-col gap-3 rounded-xl border border-border bg-card hover:bg-muted/60 p-4 text-left transition-colors active:scale-[0.98]"
            >
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5 text-primary" />
              </div>
              <span className="text-sm font-semibold text-foreground leading-tight">{action.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
