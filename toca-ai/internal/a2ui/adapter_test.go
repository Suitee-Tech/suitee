package a2ui

import (
	"strings"
	"testing"
)

func TestBuildCardsSurface_ProducesValidA2UIEnvelopes(t *testing.T) {
	envs, err := BuildCardsSurface("msg-1-cards-0", CardsBlock{
		Title: "Leads encontrados",
		Items: []CardItem{
			{
				Key:          "lead-1",
				Title:        "Maria Clara",
				Subtitle:     "Em atendimento",
				Badges:       []string{"Quente", "Site"},
				StatusColor:  "green",
				OpenPath:     "/leads/lead-1",
				Copy:         "(**) ****-7766",
				ActionPrompt: "Analisar histórico desse lead",
				Details: []CardDetail{
					{Label: "E-mail", Value: "m***a@exemplo.com.br"},
					{Label: "CPF", Value: "***4725"},
				},
			},
		},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(envs) != 2 {
		t.Fatalf("expected 2 envelopes, got %d", len(envs))
	}
	if envs[0].CreateSurface == nil || envs[0].CreateSurface.Title != "Leads encontrados" {
		t.Fatalf("missing createSurface title: %+v", envs[0])
	}
	if envs[1].UpdateComponents == nil || len(envs[1].UpdateComponents.Components) != 3 {
		t.Fatalf("expected root + list + 1 card component, got %+v", envs[1].UpdateComponents)
	}
}

func TestExtractAndBuildSurfaces_PromotesCardsAndStripsValidA2UIFence(t *testing.T) {
	input := "Resumo dos leads encontrados.\n\n" +
		"```suitee_a2ui\n" +
		`[{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"kpi-1","createSurface":{"surfaceId":"kpi-1","catalogId":"suitee.imob.v1","title":"Painel Financeiro"}},{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"kpi-1","updateComponents":{"surfaceId":"kpi-1","components":[{"id":"root","component":"Column","children":["m1"]},{"id":"m1","component":"SuiteeMetricCard","label":"Total","value":"R$ 50.000","tone":"ok"}]}}]` +
		"\n```\n\n" +
		"```suitee_cards\n" +
		`{"title":"Imóveis","items":[{"key":"p1","title":"Apto Jardins","open_path":"/imoveis/p1"}]}` +
		"\n```"

	cleaned, envs := ExtractAndBuildSurfaces("turn-99", input)
	if strings.Contains(cleaned, "```suitee_a2ui") {
		t.Fatalf("expected valid suitee_a2ui fence to be stripped from prose, got %q", cleaned)
	}
	if !strings.Contains(cleaned, "```suitee_cards") {
		t.Fatalf("expected fallback suitee_cards fence preserved, got %q", cleaned)
	}
	if len(envs) != 4 {
		t.Fatalf("expected 4 validated envelopes (2 explicit + 2 cards), got %d", len(envs))
	}
}

func TestIsEnabled_DefaultOnWithOptOut(t *testing.T) {
	t.Setenv("AI_A2UI_ENABLED", "")
	if !IsEnabled() {
		t.Fatalf("expected IsEnabled default true")
	}
	t.Setenv("AI_A2UI_ENABLED", "false")
	if IsEnabled() {
		t.Fatalf("expected IsEnabled false when AI_A2UI_ENABLED=false")
	}
}
