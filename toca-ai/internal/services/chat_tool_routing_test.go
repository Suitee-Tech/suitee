package services

import (
	"strings"
	"testing"
)

func TestBuildNoToolSuggestionsFinanceDomain(t *testing.T) {
	tools := []DeepseekTool{
		{ReadOnly: true, Function: DeepseekToolFunction{Name: "get_financial_dashboard", Description: "Resumo financeiro"}},
		{ReadOnly: true, Function: DeepseekToolFunction{Name: "search_charges", Description: "Cobranças"}},
		{ReadOnly: true, Function: DeepseekToolFunction{Name: "search_transfers", Description: "Repasses"}},
	}
	ctx := map[string]any{"label": "Financeiro", "path": "/financeiro"}
	out := buildNoToolSuggestions(ctx, tools, "resumo do mês")
	if !strings.Contains(out, "Resumo financeiro") {
		t.Fatalf("expected finance card, got:\n%s", out)
	}
	if !strings.Contains(out, "Cobranças em atraso") || !strings.Contains(out, "Repasses pendentes") {
		t.Fatalf("expected charges/transfers cards, got:\n%s", out)
	}
	if strings.Contains(out, "get_financial_summary") {
		t.Fatalf("card still references removed get_financial_summary:\n%s", out)
	}
}

func TestBuildNoToolSuggestionsLeadsDomain(t *testing.T) {
	tools := []DeepseekTool{
		{ReadOnly: true, Function: DeepseekToolFunction{Name: "search_leads", Description: "Buscar leads"}},
		{ReadOnly: true, Function: DeepseekToolFunction{Name: "get_calendar_events", Description: "Compromissos"}},
	}
	ctx := map[string]any{"label": "Leads", "path": "/leads"}
	out := buildNoToolSuggestions(ctx, tools, "liste os leads")
	if !strings.Contains(out, "Listar leads recentes") {
		t.Fatalf("expected leads card, got:\n%s", out)
	}
}

func TestFallbackReadToolAndEnrichScreenContext(t *testing.T) {
	toolIndex := map[string]DeepseekTool{
		"get_matched_properties":  {ReadOnly: true, Function: DeepseekToolFunction{Name: "get_matched_properties"}},
		"search_inspections":      {ReadOnly: true, Function: DeepseekToolFunction{Name: "search_inspections"}},
		"search_tickets":          {ReadOnly: true, Function: DeepseekToolFunction{Name: "search_tickets"}},
		"list_checklist_templates":{ReadOnly: true, Function: DeepseekToolFunction{Name: "list_checklist_templates"}},
		"search_charges":          {ReadOnly: true, Function: DeepseekToolFunction{Name: "search_charges"}},
	}

	leadCtx := map[string]any{"label": "Lead", "path": "/leads/lead-42", "entity": "lead", "entityId": "lead-42"}
	toolName, args := fallbackReadToolForUserMessage("Encontre imóveis compatíveis com este lead", leadCtx, toolIndex)
	if toolName != "get_matched_properties" || args["lead_id"] != "lead-42" {
		t.Fatalf("expected get_matched_properties with lead-42, got %q args=%#v", toolName, args)
	}

	toolName, args = fallbackReadToolForUserMessage("Liste as cobranças em atraso", map[string]any{"path": "/financeiro"}, toolIndex)
	if toolName != "search_charges" || args["status"] != "OVERDUE" {
		t.Fatalf("expected search_charges OVERDUE, got %q args=%#v", toolName, args)
	}

	toolName, _ = fallbackReadToolForUserMessage("Mostre as vistorias", map[string]any{"path": "/vistorias"}, toolIndex)
	if toolName != "search_inspections" {
		t.Fatalf("expected search_inspections, got %q", toolName)
	}

	enriched := enrichToolArgsForScreen("init_deal_checklist", map[string]any{"items_json": "[]"}, map[string]any{"path": "/esteira/deals/deal-99"}).(map[string]any)
	if enriched["deal_id"] != "deal-99" {
		t.Fatalf("expected injected deal_id 'deal-99', got %#v", enriched)
	}

	apptEnriched := enrichToolArgsForScreen("create_appointment", map[string]any{"title": "Visita"}, leadCtx).(map[string]any)
	if apptEnriched["lead_id"] != "lead-42" {
		t.Fatalf("expected injected lead_id 'lead-42', got %#v", apptEnriched)
	}

	contractCtx := map[string]any{"path": "/contratos/ctr-77"}
	if ent, entID := entityFromPath("/contratos/ctr-77"); ent != "contract" || entID != "ctr-77" {
		t.Fatalf("expected contract/ctr-77, got %q/%q", ent, entID)
	}
	ctrEnriched := enrichToolArgsForScreen("get_contract_by_id", map[string]any{}, contractCtx).(map[string]any)
	if ctrEnriched["contract_id"] != "ctr-77" {
		t.Fatalf("expected injected contract_id 'ctr-77', got %#v", ctrEnriched)
	}
	docsEnriched := enrichToolArgsForScreen("get_documents", map[string]any{}, contractCtx).(map[string]any)
	if docsEnriched["contract_id"] != "ctr-77" || docsEnriched["entity_type"] != "contract" || docsEnriched["entity_id"] != "ctr-77" {
		t.Fatalf("expected contract document enrichment, got %#v", docsEnriched)
	}
	dealDocs := enrichToolArgsForScreen("get_documents", map[string]any{}, map[string]any{"path": "/esteira/deals/deal-99"}).(map[string]any)
	if dealDocs["entity_type"] != "deal" || dealDocs["entity_id"] != "deal-99" {
		t.Fatalf("expected deal document enrichment, got %#v", dealDocs)
	}
}

func TestFormatDateTimePtBRAndToolSummaries(t *testing.T) {
	if got := formatDateTimePtBR("2026-04-10T17:30:00Z"); got != "10/04/2026 14:30" {
		t.Fatalf("expected Brasília BRT formatting, got %q", got)
	}
	if got := formatDateTimePtBR("2026-04-10"); got != "10/04/2026" {
		t.Fatalf("expected date-only BR formatting, got %q", got)
	}

	summary, handled := summarizeToolResult("search_charges", `{"data":[{"id":"chg-1","customer_name":"Ana","status":"OVERDUE","amount":2500,"due_date":"2026-04-10"}]}`, "/financeiro")
	if !handled || !strings.Contains(summary, "```suitee_cards") || !strings.Contains(summary, "Em atraso") {
		t.Fatalf("unexpected charges summary: handled=%v out=%s", handled, summary)
	}
}
