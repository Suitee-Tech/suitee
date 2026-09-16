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
