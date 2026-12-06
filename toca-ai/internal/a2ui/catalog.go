// Package a2ui implements a locked-version A2UI v1.0 wire envelope validator
// and a controlled synthetic-data spike generator under catalog suitee.imob.v1.
package a2ui

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/santhosh-tekuri/jsonschema/v6"
)

const (
	ProtocolVersion = "1.0"
	CatalogID       = "suitee.imob.v1"
)

//go:embed catalog/suitee.imob.v1.json
var catalogSchemaJSON []byte

var (
	compiledSchemaOnce sync.Once
	compiledSchema     *jsonschema.Schema
	compiledSchemaErr  error
)

// Envelope mirrors the locked A2UI v1.0 message frame transported over SSE event "a2ui".
type Envelope struct {
	Version          string            `json:"version"`
	CatalogID        string            `json:"catalogId"`
	SurfaceID        string            `json:"surfaceId"`
	CreateSurface    *CreateSurface    `json:"createSurface,omitempty"`
	UpdateComponents *UpdateComponents `json:"updateComponents,omitempty"`
	UpdateDataModel  *UpdateDataModel  `json:"updateDataModel,omitempty"`
	DeleteSurface    *DeleteSurface    `json:"deleteSurface,omitempty"`
}

type CreateSurface struct {
	SurfaceID string `json:"surfaceId"`
	CatalogID string `json:"catalogId"`
	Title     string `json:"title,omitempty"`
}

type UpdateComponents struct {
	SurfaceID  string           `json:"surfaceId"`
	Components []map[string]any `json:"components"`
}

type UpdateDataModel struct {
	SurfaceID string         `json:"surfaceId"`
	Path      string         `json:"path,omitempty"`
	Data      map[string]any `json:"data"`
}

type DeleteSurface struct {
	SurfaceID string `json:"surfaceId"`
}

func loadCatalogSchema() (*jsonschema.Schema, error) {
	compiledSchemaOnce.Do(func() {
		doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(catalogSchemaJSON))
		if err != nil {
			compiledSchemaErr = fmt.Errorf("parse a2ui catalog schema: %w", err)
			return
		}
		compiler := jsonschema.NewCompiler()
		const uri = "https://suitee.com.br/schemas/a2ui/suitee.imob.v1.json"
		if err := compiler.AddResource(uri, doc); err != nil {
			compiledSchemaErr = fmt.Errorf("register a2ui schema resource: %w", err)
			return
		}
		sch, err := compiler.Compile(uri)
		if err != nil {
			compiledSchemaErr = fmt.Errorf("compile a2ui catalog schema: %w", err)
			return
		}
		compiledSchema = sch
	})
	return compiledSchema, compiledSchemaErr
}

// ValidateEnvelope enforces the locked A2UI v1.0 wire schema and rejects
// unapproved component types, mismatched protocol/catalog IDs, or empty frames.
func ValidateEnvelope(env Envelope) error {
	if env.CreateSurface == nil && env.UpdateComponents == nil && env.UpdateDataModel == nil && env.DeleteSurface == nil {
		return errors.New("a2ui envelope must contain at least one surface operation")
	}
	sch, err := loadCatalogSchema()
	if err != nil {
		return err
	}
	raw, err := json.Marshal(env)
	if err != nil {
		return err
	}
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw))
	if err != nil {
		return err
	}
	if err := sch.Validate(inst); err != nil {
		return fmt.Errorf("a2ui schema validation failed: %w", err)
	}
	return nil
}

// BuildSyntheticDemo emits strictly synthetic A2UI v1.0 envelopes (zero real tenant or PII data)
// to exercise the native React renderer, custom Suitee catalog, bindings, and surface lifecycle.
func BuildSyntheticDemo(scenario string) ([]Envelope, error) {
	surfaceID := "spike-demo-surface"
	var envelopes []Envelope

	switch strings.ToLower(strings.TrimSpace(scenario)) {
	case "cleanup", "delete":
		envelopes = []Envelope{
			{
				Version:       ProtocolVersion,
				CatalogID:     CatalogID,
				SurfaceID:     surfaceID,
				DeleteSurface: &DeleteSurface{SurfaceID: surfaceID},
			},
		}
	default:
		envelopes = []Envelope{
			{
				Version:   ProtocolVersion,
				CatalogID: CatalogID,
				SurfaceID: surfaceID,
				CreateSurface: &CreateSurface{
					SurfaceID: surfaceID,
					CatalogID: CatalogID,
					Title:     "Painel Sintético A2UI (Demonstração)",
				},
			},
			{
				Version:   ProtocolVersion,
				CatalogID: CatalogID,
				SurfaceID: surfaceID,
				UpdateComponents: &UpdateComponents{
					SurfaceID: surfaceID,
					Components: []map[string]any{
						{
							"id":        "root",
							"component": "Column",
							"children":  []string{"header_row", "tabs"},
						},
						{
							"id":        "header_row",
							"component": "Row",
							"children":  []string{"title_txt", "env_badge"},
						},
						{
							"id":        "title_txt",
							"component": "Text",
							"text":      "Simulação Operacional (Dados Sintéticos)",
							"variant":   "subtitle",
						},
						{
							"id":        "env_badge",
							"component": "Badge",
							"text":      "Spike A2UI v1.0",
						},
						{
							"id":        "tabs",
							"component": "Tabs",
							"items": []map[string]any{
								{"id": "overview", "label": "Visão Geral", "child": "overview_col"},
								{"id": "sim", "label": "Simulador", "child": "sim_card"},
							},
						},
						{
							"id":        "overview_col",
							"component": "Column",
							"children":  []string{"kpi_row", "chart_receita", "contact_card"},
						},
						{
							"id":        "kpi_row",
							"component": "Row",
							"children":  []string{"kpi_1", "kpi_2"},
						},
						{
							"id":        "kpi_1",
							"component": "SuiteeMetricCard",
							"label":     "Repasses no mês (sintético)",
							"value":     map[string]any{"@path": "/kpis/repasses"},
							"tone":      "ok",
						},
						{
							"id":        "kpi_2",
							"component": "SuiteeMetricCard",
							"label":     "Taxa de adimplência",
							"value":     map[string]any{"@path": "/kpis/adimplencia"},
							"tone":      "info",
						},
						{
							"id":        "chart_receita",
							"component": "SuiteeChartCard",
							"title":     "Projeção Trimestral (Sintética)",
							"dataPath":  "/chart/mensal",
							"xKey":      "mes",
							"yKey":      "valor",
						},
						{
							"id":        "contact_card",
							"component": "Card",
							"title":     "Exemplo de Campo Protegido no Catálogo",
							"children":  []string{"masked_cpf", "confirm_btn"},
						},
						{
							"id":        "masked_cpf",
							"component": "SuiteeSensitiveField",
							"label":     "CPF de Demonstração",
							"value":     map[string]any{"@path": "/exemplo/cpfMascarado"},
							"tier":      "always_masked",
						},
						{
							"id":        "confirm_btn",
							"component": "Button",
							"label":     "Simular Ação Bidirecional",
							"action": map[string]any{
								"name":        "spike.simulate_proposal",
								"contextPath": "/simulador",
							},
						},
						{
							"id":        "sim_card",
							"component": "Card",
							"title":     "Ajuste de Proposta (Binding Reativo)",
							"children":  []string{"sim_valor", "sim_parcelas", "sim_entrada"},
						},
						{
							"id":        "sim_valor",
							"component": "TextField",
							"label":     "Título da proposta",
							"valuePath": "/simulador/titulo",
						},
						{
							"id":        "sim_parcelas",
							"component": "Slider",
							"label":     "Percentual de sinal (%)",
							"valuePath": "/simulador/sinalPercent",
							"min":       5,
							"max":       50,
							"step":      5,
						},
						{
							"id":        "sim_entrada",
							"component": "CheckBox",
							"label":     "Incluir vistoria prévia no checklist",
							"valuePath": "/simulador/incluirVistoria",
						},
					},
				},
			},
			{
				Version:   ProtocolVersion,
				CatalogID: CatalogID,
				SurfaceID: surfaceID,
				UpdateDataModel: &UpdateDataModel{
					SurfaceID: surfaceID,
					Data: map[string]any{
						"kpis": map[string]any{
							"repasses":    "R$ 148.500",
							"adimplencia": "96,4%",
						},
						"chart": map[string]any{
							"mensal": []map[string]any{
								{"mes": "Jan", "valor": 42000},
								{"mes": "Fev", "valor": 51000},
								{"mes": "Mar", "valor": 55500},
							},
						},
						"exemplo": map[string]any{
							"cpfMascarado": "***.***.000-00",
						},
						"simulador": map[string]any{
							"titulo":           "Proposta Sintética #101",
							"sinalPercent":     20,
							"incluirVistoria":  true,
						},
					},
				},
			},
		}
	}

	for _, env := range envelopes {
		if err := ValidateEnvelope(env); err != nil {
			return nil, err
		}
	}
	return envelopes, nil
}
