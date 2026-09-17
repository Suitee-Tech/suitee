import type { PortalVisitRequest } from "../services/portal.service";

export function isVisitClosed(visit?: PortalVisitRequest) {
  return ["Cancelado", "Concluido", "Concluído"].includes(visit?.status ?? "");
}

export function visitStatusLabel(visit: PortalVisitRequest) {
  switch (visit.status) {
    case "Confirmado": return "Visita confirmada";
    case "Reagendado": return "Visita reagendada pela imobiliária";
    case "Em Andamento": return "Visita em andamento";
    case "Concluido":
    case "Concluído": return "Visita concluída";
    case "Cancelado": return "Visita cancelada";
    default: return "Visita aguardando confirmação";
  }
}

export function visitStatusClass(visit: PortalVisitRequest): string {
  switch (visit.status) {
    case "Confirmado": return "bg-status-ok-soft text-status-ok";
    case "Reagendado":
    case "Em Andamento": return "bg-primary/10 text-primary";
    case "Concluido":
    case "Concluído": return "bg-muted text-muted-foreground";
    case "Cancelado": return "bg-status-critical-soft text-status-critical";
    default: return "bg-status-warning-soft text-status-warning";
  }
}
