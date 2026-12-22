package a2ui

import (
	"strings"
	"testing"
)

func TestExtractAndBuildSurfaces_PromotesShorthandA2UI(t *testing.T) {
	raw := "Resumo:\n```suitee_a2ui\n" +
		`[{"type":"SuiteeMetricCard","props":{"title":"Contratos Ativos","value":"5","subtitle":"Soma: R$ 8.210.000,00","tone":"success"}},{"type":"SuiteeMetricCard","props":{"title":"Taxa de Sucesso","value":"83%","subtitle":"5 fechados","tone":"ok"}}]` +
		"\n```"

	cleaned, envs := ExtractAndBuildSurfaces("msg1", raw)
	if strings.Contains(cleaned, "suitee_a2ui") {
		t.Fatalf("expected suitee_a2ui fence stripped after promotion, got: %s", cleaned)
	}
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes (createSurface + updateComponents), got %d", len(envs))
	}
	if envs[1].UpdateComponents == nil || len(envs[1].UpdateComponents.Components) != 3 {
		t.Fatalf("expected root Row + 2 metric cards, got: %#v", envs[1].UpdateComponents)
	}
	root := envs[1].UpdateComponents.Components[0]
	if root["component"] != "Row" {
		t.Fatalf("expected Row root for 2 metric cards, got: %v", root["component"])
	}
	m1 := envs[1].UpdateComponents.Components[1]
	if m1["component"] != "SuiteeMetricCard" || m1["label"] != "Contratos Ativos" || m1["change"] != "Soma: R$ 8.210.000,00" || m1["tone"] != "ok" {
		t.Fatalf("unexpected promoted metric card: %#v", m1)
	}
}

func TestExtractAndBuildSurfaces_SupportsBareArraySuiteeCards(t *testing.T) {
	raw := "Lista:\n```suitee_cards\n" +
		`[{"id":"p1","title":"Casa Jardins","subtitle":"Jardins","price":"R$ 2.500.000","type":"Casa","status_color":"green","open_path":"/imoveis/p1"}]` +
		"\n```"

	_, envs := ExtractAndBuildSurfaces("msg2", raw)
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes for bare-array suitee_cards, got %d", len(envs))
	}
	comps := envs[1].UpdateComponents.Components
	if len(comps) < 3 {
		t.Fatalf("expected at least 3 components, got %d", len(comps))
	}
	card := comps[2]
	if card["component"] != "SuiteePropertyCard" || card["title"] != "Casa Jardins" || card["openPath"] != "/imoveis/p1" {
		t.Fatalf("unexpected promoted card: %#v", card)
	}
}

func TestExtractAndBuildSurfaces_NormalizesButtonRouteContextPath(t *testing.T) {
	raw := "```suitee_a2ui\n" +
		`[{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"fin-1","createSurface":{"surfaceId":"fin-1","catalogId":"suitee.imob.v1"}},{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"fin-1","updateComponents":{"surfaceId":"fin-1","components":[{"id":"root","component":"Row","children":["b1"]},{"id":"b1","component":"Button","label":"Ver repasses","action":{"name":"open_path","contextPath":"/financeiro/repasses"}}]}}]` +
		"\n```"

	_, envs := ExtractAndBuildSurfaces("btn1", raw)
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes, got %d", len(envs))
	}
	btn := envs[1].UpdateComponents.Components[1]
	act, ok := btn["action"].(map[string]any)
	if !ok {
		t.Fatalf("expected action map, got %#v", btn["action"])
	}
	ctxMap, ok := act["context"].(map[string]any)
	if !ok || ctxMap["openPath"] != "/financeiro/repasses" {
		t.Fatalf("expected openPath promoted from contextPath, got %#v", act["context"])
	}
}

func TestExtractAndBuildSurfaces_NormalizesTabsAndStructuredListDashboard(t *testing.T) {
	raw := "Resumo.\n\n```suitee_a2ui\n" +
		`[{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"fin-dash-1","createSurface":{"surfaceId":"fin-dash-1","catalogId":"suitee.imob.v1","title":"Dashboard financeiro"}},{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"fin-dash-1","updateComponents":{"surfaceId":"fin-dash-1","components":[{"id":"root","component":"Column","children":["kpis","div1","tabs"]},{"id":"kpis","component":"Row","children":["m1"]},{"id":"m1","component":"SuiteeMetricCard","label":"Recebido no período","value":"R$ 2.700.000,00","change":"1 cobrança paga","tone":"ok"},{"id":"div1","component":"Divider"},{"id":"tabs","component":"Tabs","tabs":[{"label":"Fluxo de caixa","children":["fc"]},{"label":"Inadimplência","children":["inad","extra"]}]},{"id":"fc","component":"Card","children":["fcList"]},{"id":"fcList","component":"List","items":[{"title":"Comissão de fechamento (40%)","subtitle":"Pendente","trailing":"R$ 64.800,00"}]},{"id":"inad","component":"Text","text":"Sem atrasos"},{"id":"extra","component":"Text","text":"0 títulos"}]}}]` +
		"\n```"

	cleaned, envs := ExtractAndBuildSurfaces("fin", raw)
	if strings.Contains(cleaned, "fin-dash-1") || strings.Contains(cleaned, "suitee_a2ui") {
		t.Fatalf("expected suitee_a2ui dashboard fence stripped, got: %s", cleaned)
	}
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes, got %d", len(envs))
	}
	comps := envs[1].UpdateComponents.Components
	var tabsComp map[string]any
	var synthCol map[string]any
	for _, c := range comps {
		if c["id"] == "tabs" {
			tabsComp = c
		}
		if c["id"] == "tabs_tab_1_col" {
			synthCol = c
		}
	}
	if tabsComp == nil {
		t.Fatalf("missing tabs component")
	}
	if _, hasOld := tabsComp["tabs"]; hasOld {
		t.Fatalf("expected legacy tabs key removed")
	}
	items, ok := tabsComp["items"].([]map[string]any)
	if !ok || len(items) != 2 {
		t.Fatalf("expected 2 normalized tab items, got %#v", tabsComp["items"])
	}
	if items[0]["child"] != "fc" || items[1]["child"] != "tabs_tab_1_col" {
		t.Fatalf("unexpected tab item children: %#v", items)
	}
	if synthCol == nil || synthCol["component"] != "Column" {
		t.Fatalf("expected synthesized Column wrapper for multi-child tab, got %#v", synthCol)
	}
}

func TestExtractAndBuildSurfaces_PreservesExplicitSurfaceIDOnShorthandWrapper(t *testing.T) {
	raw := "```suitee_a2ui\n" +
		`{"surfaceId":"fin-dash-shorthand","title":"Painel Caixa","components":[{"id":"m1","component":"SuiteeMetricCard","label":"Caixa","value":"R$ 100"}]}` +
		"\n```"

	_, envs := ExtractAndBuildSurfaces("fallback", raw)
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes, got %d", len(envs))
	}
	if envs[0].SurfaceID != "fin-dash-shorthand" || envs[0].CreateSurface.Title != "Painel Caixa" {
		t.Fatalf("expected preserved surfaceId and title, got %#v", envs[0])
	}
}

func TestExtractAndBuildSurfaces_PromotesFlatTypeOperationEnvelopesAndJSONFence(t *testing.T) {
	raw := "Resumo.\n\n```json\n" +
		`[{"type":"createSurface","surfaceId":"pipeline-resumo","title":"Resumo da esteira"},{"type":"updateComponents","surfaceId":"pipeline-resumo","components":[{"type":"SuiteeMetricCard","label":"Negociações ativas","value":"1","tone":"info"},{"type":"SuiteeMetricCard","label":"Propostas","value":"1","tone":"ok"},{"type":"SuiteeMetricCard","label":"Valor da negociação","value":"R$ 3.200.000,00","tone":"ok"}]}]` +
		"\n```"

	cleaned, envs := ExtractAndBuildSurfaces("flat", raw)
	if strings.Contains(cleaned, "pipeline-resumo") || strings.Contains(cleaned, "createSurface") {
		t.Fatalf("expected flat A2UI json fence stripped, got: %s", cleaned)
	}
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes (createSurface + updateComponents), got %d", len(envs))
	}
	if envs[0].CreateSurface == nil || envs[0].CreateSurface.Title != "Resumo da esteira" {
		t.Fatalf("expected createSurface title preserved, got %#v", envs[0].CreateSurface)
	}
	comps := envs[1].UpdateComponents.Components
	if len(comps) != 4 || comps[0]["id"] != "root" || comps[0]["component"] != "Row" {
		t.Fatalf("expected synthesized Row root + 3 SuiteeMetricCard items, got %#v", comps)
	}
	if comps[1]["component"] != "SuiteeMetricCard" || comps[1]["id"] != "c0" {
		t.Fatalf("expected promoted type->component and generated id, got %#v", comps[1])
	}
}

func TestExtractAndBuildSurfaces_PreservesNonA2UIJSONFence(t *testing.T) {
	raw := "Dados:\n```json\n" + `[{"id":"1","title":"Casa Jardins","status":"PENDING"}]` + "\n```"
	cleaned, envs := ExtractAndBuildSurfaces("non-a2ui", raw)
	if len(envs) != 0 {
		t.Fatalf("expected 0 envelopes for plain data JSON fence, got %d", len(envs))
	}
	if !strings.Contains(cleaned, "Casa Jardins") {
		t.Fatalf("expected non-A2UI JSON fence untouched, got %s", cleaned)
	}
}

func TestExtractAndBuildSurfaces_NormalizesInputFieldAliases(t *testing.T) {
	raw := "```suitee_a2ui\n" +
		`[{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"f1","createSurface":{"surfaceId":"f1","catalogId":"suitee.imob.v1"}},{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"f1","updateComponents":{"surfaceId":"f1","components":[{"id":"root","component":"Column","children":["n","r"]},{"id":"n","component":"TextField","title":"Nome","bind":"form.name"},{"id":"r","component":"ChoicePicker","label":"Perfil","name":"role","items":[{"label":"Comprador","value":"buyer"}]}]}}]` +
		"\n```"

	_, envs := ExtractAndBuildSurfaces("fields", raw)
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes, got %d", len(envs))
	}
	comps := envs[1].UpdateComponents.Components
	if comps[1]["label"] != "Nome" || comps[1]["valuePath"] != "/form/name" {
		t.Fatalf("expected TextField normalized label/valuePath, got %#v", comps[1])
	}
	opts, ok := comps[2]["options"].([]any)
	if !ok || len(opts) != 1 || comps[2]["valuePath"] != "/role" {
		t.Fatalf("expected ChoicePicker normalized options/valuePath, got %#v", comps[2])
	}
}
