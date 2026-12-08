package services

import (
	"context"
	"errors"
	"strings"

	pkgAuth "github.com/oginoino/toca/pkg/auth"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
)

// P1/A8 (continuação) — autorização por TOOL do agente.
//
// A revisão de permissões (docs/reviews/2026-09-19-permissoes-acesso-review.md,
// achado A8) registrou que a execução de tools do agente não tinha permissão
// nenhuma: a autorização repousava (a) no rank do MCP — hoje derivado de claims
// verificados (P0/C7) — e (b) nos guards dos serviços de destino.
//
// O que falta e é feito aqui: o agente poder tocar um domínio que o PAPEL do
// usuário não pode. O rank do MCP é grosso (lê/escreve); a permissão do catálogo
// é a granularidade que o tenant governa. Então toda tool de ESCRITA exige a
// permissão de escrita do domínio que ela toca, na matriz do tenant.
//
// Tools de LEITURA não entram no mapa de propósito: quem lê já passa pelos guards
// HTTP do destino, e mapear leitura aqui duplicaria decisões que o HTTP toma com
// as mesmas permissões — inclusive as isenções deliberadas (a LISTA de corretores,
// por exemplo, é dado de referência liberado a qualquer autenticado).

// ErrToolPermissionDenied é devolvido quando o papel do chamador não tem a
// permissão exigida pela tool.
var ErrToolPermissionDenied = errors.New("permission denied for this tool")

// toolWritePermissions mapeia tool de escrita → permissão do catálogo.
//
// O domínio vem da metadata da própria tool no toca-mcp
// (`toolWithMeta(t, "<domain>", "<minRole>", readOnly, destructive)`), e o teste
// `TestEveryWriteToolHasAPermission` lê aquele arquivo para garantir que uma tool
// de escrita nova não entre sem decisão explícita aqui.
var toolWritePermissions = map[string]string{
	// crm — leads
	"create_lead":               "leads:write",
	"update_lead":               "leads:write",
	"add_lead_note":             "leads:write",
	"add_lead_note_from_screen": "leads:write",

	// deals (esteira) — inclui checklist, que é mutação do negócio
	"create_deal":                        "deals:write",
	"create_deal_from_lead_and_property": "deals:write",
	"update_deal_status":                 "deals:write",
	"init_deal_checklist":                "deals:write",
	"add_deal_checklist_item":            "deals:write",
	"solicit_deal_checklist_item":        "deals:write",
	"update_deal_checklist_item_status":  "deals:write",
	"remove_deal_checklist_item":         "deals:write",

	// imóveis
	"create_property":           "properties:capture",
	"add_property_owner":        "properties:capture",
	"link_lead_to_property":     "properties:write",
	"unlink_lead_from_property": "properties:write",
	"set_property_active_deal":  "properties:write",

	// contratos
	"create_contract": "contracts:write",

	// agenda — as rotas de /appointments do toca-calendar usam deals:write
	"create_appointment": "deals:write",
	"update_appointment": "deals:write",

	// vistorias
	"create_inspection": "rentals:inspect",
	"update_inspection": "rentals:inspect",
}

// toolReadPermissions mapeia cada ferramenta de leitura do toca-mcp para a(s)
// permissão(ões) HTTP equivalentes do catálogo (semântica RequireAny).
// Fatia vazia indica recurso público ao tenant autenticado com ai:use (ex.:
// lista de corretores, aparência da empresa, Central de Ajuda).
var toolReadPermissions = map[string][]string{
	// abertos ao membro autenticado com ai:use
	"search_help":          {},
	"get_help_topic":       {},
	"get_company_settings": {},
	"get_brokers":          {},
	"search_brokers":       {},

	// crm — corretores e leads
	"get_broker_by_id":       {"brokers:read"},
	"get_broker_performance": {"brokers:read"},
	"search_leads":           {"leads:read"},
	"get_lead_by_email":      {"leads:read"},
	"get_lead_by_phone":      {"leads:read"},
	"get_lead_by_display_id": {"leads:read"},
	"get_lead_by_id":         {"leads:read"},

	// imóveis
	"search_properties":  {"properties:read"},
	"get_property_by_id": {"properties:read"},

	// esteira e agenda
	"search_deals":        {"deals:read"},
	"get_deal_by_id":      {"deals:read"},
	"get_deals_pipeline":  {"deals:read"},
	"get_calendar_events": {"deals:read"},
	"search_appointments": {"deals:read"},
	"get_appointment_by_id": {"deals:read"},

	// contratos, modelos e documentos
	"get_contracts":               {"contracts:read"},
	"get_contract_by_id":          {"contracts:read"},
	"list_contract_templates":     {"templates:read"},
	"get_contract_template_by_id": {"templates:read"},
	"get_documents":               {"documents:read"},

	// financeiro e fiscal
	"search_charges":             {"charges:read"},
	"get_financial_charges":      {"charges:read"},
	"search_transactions":        {"finance:read"},
	"search_transfers":           {"finance:read"},
	"search_invoices":            {"finance:read"},
	"get_financial_transactions": {"finance:read"},
	"get_financial_transfers":    {"finance:read"},
	"get_financial_invoices":     {"finance:read"},
	"get_financial_summary":      {"finance:read"},
	"get_financial_dashboard":    {"collections:read", "charges:read"},
	"get_delinquency_aging":      {"collections:read", "charges:read"},
	"get_fiscal_reports":         {"fiscal:read"},
	"get_matched_properties":     {"leads:read"},
	"get_deal_stats":             {"deals:read"},
	"list_checklist_templates":   {"deals:read"},
	"search_inspections":         {"rentals:inspect"},
	"get_inspection_by_id":       {"rentals:inspect"},
	"search_tickets":             {"tickets:read"},
}

// ToolWritePermission devolve a permissão exigida por uma tool de escrita.
func ToolWritePermission(toolName string) (string, bool) {
	perm, ok := toolWritePermissions[strings.TrimSpace(toolName)]
	return perm, ok
}

// ToolReadPermissions devolve as permissões (semântica OU) associadas a uma tool de leitura conhecida.
func ToolReadPermissions(toolName string) ([]string, bool) {
	perms, ok := toolReadPermissions[strings.TrimSpace(toolName)]
	return perms, ok
}

// authorizeToolCall decide se o chamador pode executar a tool.
//
// Fail-closed: tool de escrita sem permissão no mapa, sem provider configurado ou
// sem papel identificado no contexto é NEGADA. Tool de leitura passa aqui porque
// os guards HTTP do destino decidem — mas tools conhecidas não emitem mais ruído
// de `ai.tool_unmapped`, e FilterAuthorizedTools remove antecipadamente do catálogo
// qualquer tool cujo papel não possua a permissão de domínio correspondente.
func (s *ChatService) authorizeToolCall(ctx context.Context, toolName string) error {
	perm, mapped := ToolWritePermission(toolName)
	if !mapped {
		if _, isKnownRead := ToolReadPermissions(toolName); !isKnownRead {
			logger.Info("ai.tool_unmapped", "event", "ai.tool_unmapped", "tool", toolName)
		}
		return nil
	}

	if s.permissionProvider == nil {
		logger.Warn("ai.tool_permission_provider_missing",
			"event", "ai.tool_permission_provider_missing", "tool", toolName, "permission", perm)
		return ErrToolPermissionDenied
	}

	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil || strings.TrimSpace(tenantID) == "" {
		return ErrToolPermissionDenied
	}

	roles, err := s.permissionProvider.GetRolesMap(ctx, tenantID, perm)
	if err != nil {
		logger.Warn("ai.tool_permission_lookup_failed",
			"event", "ai.tool_permission_lookup_failed", "tool", toolName, "permission", perm, "error", err.Error())
		return ErrToolPermissionDenied
	}

	role, _ := pkgcontext.GetFunctionalRole(ctx)
	role = strings.ToLower(strings.TrimSpace(role))
	// O mapa é "quais papéis têm a permissão": o papel do CHAMADOR precisa estar
	// nele. O perfil root (owner/admin) já vem resolvido pelo próprio provider,
	// que devolve o papel do chamador marcado como permitido — não cabe a este
	// código inventar bypass a partir do mapa.
	if allowed, ok := roles[role]; ok && allowed {
		return nil
	}

	logger.Warn("ai.tool_permission_denied",
		"event", "ai.tool_permission_denied",
		"tool", toolName, "permission", perm, "tenant_id", tenantID, "functional_role", role)
	return ErrToolPermissionDenied
}

// FilterAuthorizedTools remove do catálogo ferramentas cujas permissões de escrita
// ou leitura não estejam cobertas para o papel do chamador no tenant atual.
// Evita expor chips na interface ou oferecer ao modelo ferramentas que falhariam
// com 403 em tempo de execução.
func (s *ChatService) FilterAuthorizedTools(ctx context.Context, tools []DeepseekTool) []DeepseekTool {
	if len(tools) == 0 || s == nil || s.permissionProvider == nil {
		return tools
	}
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil || strings.TrimSpace(tenantID) == "" {
		return tools
	}
	userPerm, _ := pkgcontext.GetUserPermission(ctx)
	if pkgAuth.IsRootProfile(userPerm) {
		return tools
	}
	role, _ := pkgcontext.GetFunctionalRole(ctx)
	role = strings.ToLower(strings.TrimSpace(role))

	cache := make(map[string]bool)
	hasPermission := func(perm string) bool {
		if allowed, cached := cache[perm]; cached {
			return allowed
		}
		roles, err := s.permissionProvider.GetRolesMap(ctx, tenantID, perm)
		if err != nil {
			cache[perm] = false
			return false
		}
		allowed := role != "" && roles[role]
		cache[perm] = allowed
		return allowed
	}

	filtered := make([]DeepseekTool, 0, len(tools))
	for _, t := range tools {
		name := strings.TrimSpace(t.Function.Name)
		if perm, isWrite := ToolWritePermission(name); isWrite {
			if !hasPermission(perm) {
				continue
			}
			filtered = append(filtered, t)
			continue
		}
		if perms, isKnownRead := ToolReadPermissions(name); isKnownRead {
			if len(perms) == 0 {
				filtered = append(filtered, t)
				continue
			}
			allowed := false
			for _, perm := range perms {
				if hasPermission(perm) {
					allowed = true
					break
				}
			}
			if !allowed {
				continue
			}
		}
		filtered = append(filtered, t)
	}
	return filtered
}

// WithPermissionProvider habilita a autorização por tool.
func (s *ChatService) WithPermissionProvider(p pkgAuth.PermissionProvider) *ChatService {
	s.permissionProvider = p
	return s
}
