import { useMemo } from "react";
import type { MCPTool } from "../../../services/ai.service";

const EXACT_ROUTE_LABELS: Record<string, string> = {
  "/": "Painel",
  "/painel": "Painel",
  "/dashboard": "Painel",
  "/configuracoes": "Configurações",
  "/perfil": "Meu perfil",
  "/assinatura": "Assinatura",
  "/ajuda": "Ajuda",
  "/inteligencia": "Suitee IA",
};

const PREFIX_ROUTE_LABELS: Array<[string, string]> = [
  ["/leads/", "Leads · Detalhes"],
  ["/leads", "Leads"],
  ["/roleta", "Roleta de leads"],
  ["/imoveis/", "Imóveis · Detalhes"],
  ["/properties/", "Imóveis · Detalhes"],
  ["/imoveis", "Imóveis"],
  ["/properties", "Imóveis"],
  ["/captacoes", "Captação de imóveis"],
  ["/contratos/", "Contratos · Detalhes"],
  ["/contratos", "Contratos"],
  ["/modelos-contrato", "Modelos de contrato"],
  ["/documentos", "Documentos"],
  ["/agenda", "Agenda"],
  ["/calendar", "Agenda"],
  ["/mensagens", "Mensagens"],
  ["/messages", "Mensagens"],
  ["/esteira/deals/", "Esteira · Detalhes"],
  ["/esteira", "Esteira"],
  ["/financeiro", "Financeiro"],
  ["/finance", "Financeiro"],
  ["/fiscal", "Fiscal"],
  ["/inadimplencia", "Inadimplência"],
  ["/relatorios", "Relatórios"],
  ["/reports", "Relatórios"],
  ["/locacao", "Locação"],
  ["/vistorias", "Vistorias"],
  ["/manutencao", "Manutenção"],
  ["/chamados", "Chamados"],
  ["/parceiros", "Parceiros"],
  ["/configuracoes", "Configurações"],
];

export function resolveContextLabel(pathname: string): string {
  const clean = (pathname || "/").split("?")[0] || "/";
  if (EXACT_ROUTE_LABELS[clean]) return EXACT_ROUTE_LABELS[clean];
  for (const [prefix, label] of PREFIX_ROUTE_LABELS) {
    if (clean.startsWith(prefix)) return label;
  }
  return "Painel";
}

export function useAIChatContext(
  pathname: string,
  search: string,
  availableToolNames: string[],
) {
  const contextLabel = useMemo(() => resolveContextLabel(pathname), [pathname]);

  const screenContext = useMemo(() => {
    const path = pathname || "/";
    let entity = "";
    let entity_id = "";
    const leadMatch = path.match(/^\/leads\/([^/]+)/);
    if (leadMatch?.[1]) {
      entity = "lead";
      entity_id = leadMatch[1];
    }
    const propMatch = path.match(/^\/(imoveis|properties)\/([^/]+)/);
    if (propMatch?.[2]) {
      entity = "property";
      entity_id = propMatch[2];
    }
    const dealMatch = path.match(/^\/esteira\/deals\/([^/]+)/);
    if (dealMatch?.[1]) {
      entity = "deal";
      entity_id = dealMatch[1];
    }
    const contractMatch = path.match(/^\/contratos\/([^/]+)/);
    if (contractMatch?.[1]) {
      entity = "contract";
      entity_id = contractMatch[1];
    }
    return {
      path,
      search,
      label: contextLabel,
      entity,
      entity_id,
    };
  }, [contextLabel, pathname, search]);

  const screenShortcutTools = useMemo(() => {
    const has = (...names: string[]) => names.filter((n) => availableToolNames.includes(n));
    const label = contextLabel.toLowerCase();
    const ent = screenContext.entity;
    const isVistoriasTab = label.includes("manuten") && (search || "").toLowerCase().includes("tab=vistorias");
    if (ent === "lead") {
      return has("get_lead_by_id", "get_matched_properties", "add_lead_note_from_screen", "update_lead", "create_appointment");
    }
    if (ent === "property") {
      return has("get_property_by_id", "search_inspections", "create_appointment", "search_leads");
    }
    if (ent === "deal") {
      return has("get_deal_by_id", "list_checklist_templates", "update_deal_status", "create_contract", "get_documents");
    }
    if (ent === "contract") {
      return has("get_contract_by_id", "search_inspections", "get_documents", "search_charges");
    }
    if (label.includes("roleta")) {
      return has("search_leads", "search_brokers");
    }
    if (label.includes("lead")) {
      return has("search_leads", "create_lead", "search_brokers", "search_properties", "get_deals_pipeline");
    }
    if (label.includes("capta") || label.includes("imóve") || label.includes("imove") || label.includes("propriedad")) {
      return has("search_properties", "create_property", "search_inspections", "search_leads");
    }
    if (label.includes("esteira") || label.includes("negóci") || label.includes("negocia") || label.includes("deal")) {
      return has("get_deals_pipeline", "get_deal_stats", "list_checklist_templates", "create_deal");
    }
    if (label.includes("financ")) {
      return has("get_financial_summary", "get_financial_dashboard", "search_charges", "search_transactions", "search_transfers", "search_invoices");
    }
    if (label.includes("agenda") || label.includes("calend") || label.includes("compromiss")) {
      return has("search_appointments", "create_appointment", "search_inspections");
    }
    if (label.includes("vistoria") || isVistoriasTab) {
      return has("search_inspections", "get_contracts", "search_properties");
    }
    if (label.includes("chamado") || label.includes("manuten")) {
      return has("search_tickets", "search_inspections", "search_properties", "get_contracts");
    }
    if (label.includes("loca")) {
      return has("get_contracts", "search_inspections", "search_tickets", "search_charges");
    }
    if (label.includes("relat")) {
      return has("get_deal_stats", "get_financial_summary", "get_fiscal_reports", "get_delinquency_aging");
    }
    if (label.includes("document")) return has("get_documents", "search_leads", "get_contracts");
    if (label.includes("modelo") || label.includes("contrato")) return has("get_contracts", "list_contract_templates", "get_documents");
    if (label.includes("fiscal")) return has("get_fiscal_reports", "get_financial_summary", "get_documents");
    if (label.includes("inadimpl")) return has("get_delinquency_aging", "search_charges", "get_financial_dashboard");
    return has("search_leads", "search_properties", "search_appointments", "get_deals_pipeline", "get_financial_summary", "search_inspections");
  }, [availableToolNames, contextLabel, screenContext.entity, search]);

  return { contextLabel, screenContext, screenShortcutTools };
}

export function extractAvailableToolNames(tools: MCPTool[] | null): string[] {
  return (tools ?? []).map((t) => t.function?.name).filter((n): n is string => Boolean(n));
}
