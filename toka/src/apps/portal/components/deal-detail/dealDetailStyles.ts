import type { PortalDealTone } from "../../pages/PortalDealDetail.presentation";

export const TONE_STYLES: Record<PortalDealTone, { card: string; icon: string; badge: string }> = {
  neutral: {
    card: "border-border bg-card",
    icon: "bg-muted text-muted-foreground",
    badge: "bg-muted text-muted-foreground",
  },
  info: {
    card: "border-primary/20 bg-primary-50/60",
    icon: "bg-primary-100 text-primary-700",
    badge: "bg-primary-100 text-primary-700",
  },
  warning: {
    card: "border-status-warning/25 bg-status-warning-soft/60",
    icon: "bg-status-warning-soft text-status-warning",
    badge: "bg-status-warning-soft text-status-warning",
  },
  success: {
    card: "border-status-ok/25 bg-status-ok-soft/60",
    icon: "bg-status-ok-soft text-status-ok",
    badge: "bg-status-ok-soft text-status-ok",
  },
  critical: {
    card: "border-status-critical/25 bg-status-critical-soft/60",
    icon: "bg-status-critical-soft text-status-critical",
    badge: "bg-status-critical-soft text-status-critical",
  },
};
