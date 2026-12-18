import { usePermissionsContext } from "../../context/PermissionsContext";

export type PlanFeatureKey =
  | "crm"
  | "portfolio"
  | "rentals"
  | "finance"
  | "calendar"
  | "contracts"
  | "documents"
  | "sites"
  | "partnerships"
  | "exports"
  | "audit_trail"
  | "client_portal"
  | "electronic_signature"
  | "reports"
  | "intelligence"
  | "mcp"
  | "whatsapp"
  | "portals"
  | "site_seo"
  | "site_white_label"
  | "custom_domain";

export type PlanResourceKey = "leads" | "properties" | "users";

export const FEATURE_LABELS: Record<string, string> = {
  crm: "Leads & CRM",
  portfolio: "Portfólio de imóveis",
  rentals: "Gestão de locação",
  finance: "Financeiro & DIMOB",
  calendar: "Agenda da equipe",
  contracts: "Contratos",
  documents: "Gestão de documentos",
  sites: "Site de imóveis",
  partnerships: "Parcerias entre corretores",
  exports: "Exportações CSV",
  audit_trail: "Trilha de auditoria",
  client_portal: "Portal do cliente",
  electronic_signature: "Assinatura eletrônica",
  reports: "Relatórios gerenciais, DRE e métricas",
  intelligence: "Suitee IA & OCR de documentos",
  mcp: "Automações e ferramentas (MCP)",
  whatsapp: "WhatsApp integrado (OpenWA)",
  portals: "Portais imobiliários externos",
  site_seo: "SEO personalizado por página no site",
  site_white_label: "Site sem marca d'água Suitee",
  custom_domain: "Domínio próprio no site",
  subscription: "Assinatura da plataforma",
};

export const RESOURCE_LABELS: Record<PlanResourceKey, { singular: string; plural: string }> = {
  leads: { singular: "lead", plural: "leads" },
  properties: { singular: "imóvel", plural: "imóveis" },
  users: { singular: "membro", plural: "membros" },
};

export function formatFeatureLabel(feature?: string): string {
  if (!feature) return "Recursos da plataforma";
  return FEATURE_LABELS[feature] ?? feature;
}

export function formatResourceLabel(resource?: string): { singular: string; plural: string } {
  if (resource === "leads" || resource === "properties" || resource === "users") {
    return RESOURCE_LABELS[resource];
  }
  return { singular: "registro", plural: "registros" };
}

export function useCanManageSubscription(): boolean {
  const perms = usePermissionsContext();
  if (!perms) return false;
  return (
    perms.functionalRole === "admin" ||
    perms.baseRole === "admin" ||
    (Boolean(perms.can?.("module:admin")) && Boolean(perms.can?.("settings:manage_general")))
  );
}

