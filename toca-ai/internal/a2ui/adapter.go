package a2ui

import (
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strings"
)

// CardsBlock mirrors legacy suitee_cards payloads so existing tool summaries and LLM outputs
// seamlessly promote into validated A2UI v1.0 surfaces while retaining fallback compatibility.
type CardsBlock struct {
	Title string     `json:"title,omitempty"`
	Items []CardItem `json:"items"`
}

type CardItem struct {
	Key          string         `json:"key,omitempty"`
	Title        string         `json:"title"`
	Subtitle     string         `json:"subtitle,omitempty"`
	Badges       []string       `json:"badges,omitempty"`
	StatusColor  string         `json:"status_color,omitempty"`
	OpenPath     string         `json:"open_path,omitempty"`
	Copy         string         `json:"copy,omitempty"`
	ActionPrompt string         `json:"action_prompt,omitempty"`
	Metadata     []CardMetadata `json:"metadata,omitempty"`
	Details      []CardDetail   `json:"details,omitempty"`
}

type CardMetadata struct {
	Kind  string `json:"kind"`
	Value string `json:"value"`
}

type CardDetail struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

var (
	suiteeCardsFenceRe = regexp.MustCompile("(?s)```suitee_cards\\s*([\\s\\S]*?)```")
	suiteeA2UIFenceRe  = regexp.MustCompile("(?s)```suitee_a2ui\\s*([\\s\\S]*?)```")
)

// IsEnabled reports whether native A2UI v1.0 surface generation and streaming are active
// (enabled by default; set AI_A2UI_ENABLED=false|0|no to disable).
func IsEnabled() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("AI_A2UI_ENABLED")))
	if v == "" {
		return true
	}
	return v != "false" && v != "0" && v != "no"
}

// BuildCardsSurface converts a validated suitee_cards block into A2UI v1.0 envelopes
// using suitee.imob.v1 components and schema validation.
func BuildCardsSurface(surfaceID string, block CardsBlock) ([]Envelope, error) {
	sid := strings.TrimSpace(surfaceID)
	if sid == "" {
		sid = "cards-surface"
	}
	if len(sid) > 80 {
		sid = sid[:80]
	}

	children := make([]string, 0, len(block.Items))
	components := make([]map[string]any, 0, len(block.Items)+2)

	for i, item := range block.Items {
		cardID := fmt.Sprintf("item_%d", i)
		children = append(children, cardID)

		comp := map[string]any{
			"id":        cardID,
			"component": "SuiteePropertyCard",
			"title":     item.Title,
		}
		if strings.TrimSpace(item.Subtitle) != "" {
			comp["subtitle"] = item.Subtitle
		}
		if len(item.Badges) > 0 {
			comp["badges"] = item.Badges
		}
		if strings.TrimSpace(item.StatusColor) != "" {
			comp["statusColor"] = item.StatusColor
		}
		if strings.TrimSpace(item.OpenPath) != "" {
			comp["openPath"] = item.OpenPath
		}
		if strings.TrimSpace(item.Copy) != "" {
			comp["copy"] = item.Copy
		}
		if strings.TrimSpace(item.ActionPrompt) != "" {
			comp["actionPrompt"] = item.ActionPrompt
		}
		if len(item.Metadata) > 0 {
			meta := make([]map[string]any, 0, len(item.Metadata))
			for _, m := range item.Metadata {
				meta = append(meta, map[string]any{"kind": m.Kind, "value": m.Value})
			}
			comp["metadata"] = meta
		}
		if len(item.Details) > 0 {
			details := make([]map[string]any, 0, len(item.Details))
			for _, d := range item.Details {
				details = append(details, map[string]any{"label": d.Label, "value": d.Value})
			}
			comp["details"] = details
		}
		components = append(components, comp)
	}

	rootChildren := []string{"items_list"}
	rootComponents := []map[string]any{
		{
			"id":        "root",
			"component": "Column",
			"children":  rootChildren,
		},
		{
			"id":        "items_list",
			"component": "List",
			"children":  children,
		},
	}
	allComponents := append(rootComponents, components...)

	envelopes := []Envelope{
		{
			Version:   ProtocolVersion,
			CatalogID: CatalogID,
			SurfaceID: sid,
			CreateSurface: &CreateSurface{
				SurfaceID: sid,
				CatalogID: CatalogID,
				Title:     strings.TrimSpace(block.Title),
			},
		},
		{
			Version:   ProtocolVersion,
			CatalogID: CatalogID,
			SurfaceID: sid,
			UpdateComponents: &UpdateComponents{
				SurfaceID:  sid,
				Components: allComponents,
			},
		},
	}

	for _, env := range envelopes {
		if err := ValidateEnvelope(env); err != nil {
			return nil, err
		}
	}
	return envelopes, nil
}

// ExtractAndBuildSurfaces parses any explicit ```suitee_a2ui blocks and promotes
// ```suitee_cards blocks into validated A2UI v1.0 envelopes.
// Valid suitee_a2ui fences are removed from cleanedText while suitee_cards fences
// remain preserved in cleanedText as safe backward-compatible fallback payloads.
func ExtractAndBuildSurfaces(surfacePrefix string, content string) (string, []Envelope) {
	if strings.TrimSpace(content) == "" {
		return content, nil
	}

	prefix := strings.TrimSpace(surfacePrefix)
	if prefix == "" {
		prefix = "ai"
	}

	var envelopes []Envelope
	surfaceIdx := 0

	cleaned := suiteeA2UIFenceRe.ReplaceAllStringFunc(content, func(full string) string {
		matches := suiteeA2UIFenceRe.FindStringSubmatch(full)
		if len(matches) < 2 {
			return full
		}
		parsedEnvs, ok := parseA2UIJSONEnvelopes(strings.TrimSpace(matches[1]), fmt.Sprintf("%s-s%d", prefix, surfaceIdx))
		if !ok {
			return full
		}
		surfaceIdx++
		envelopes = append(envelopes, parsedEnvs...)
		return ""
	})

	cardMatches := suiteeCardsFenceRe.FindAllStringSubmatch(cleaned, -1)
	for _, m := range cardMatches {
		if len(m) < 2 {
			continue
		}
		var block CardsBlock
		if err := json.Unmarshal([]byte(strings.TrimSpace(m[1])), &block); err != nil || len(block.Items) == 0 {
			continue
		}
		cardEnvs, err := BuildCardsSurface(fmt.Sprintf("%s-cards-%d", prefix, surfaceIdx), block)
		if err != nil {
			continue
		}
		surfaceIdx++
		envelopes = append(envelopes, cardEnvs...)
	}

	return strings.TrimSpace(cleaned), envelopes
}

func parseA2UIJSONEnvelopes(raw string, fallbackSurfaceID string) ([]Envelope, bool) {
	if raw == "" {
		return nil, false
	}

	normalize := func(env *Envelope) {
		if env.Version == "" {
			env.Version = ProtocolVersion
		}
		if env.CatalogID == "" {
			env.CatalogID = CatalogID
		}
		if strings.TrimSpace(env.SurfaceID) == "" {
			env.SurfaceID = fallbackSurfaceID
		}
		if env.CreateSurface != nil {
			if env.CreateSurface.SurfaceID == "" {
				env.CreateSurface.SurfaceID = env.SurfaceID
			}
			if env.CreateSurface.CatalogID == "" {
				env.CreateSurface.CatalogID = CatalogID
			}
		}
		if env.UpdateComponents != nil && env.UpdateComponents.SurfaceID == "" {
			env.UpdateComponents.SurfaceID = env.SurfaceID
		}
		if env.UpdateDataModel != nil && env.UpdateDataModel.SurfaceID == "" {
			env.UpdateDataModel.SurfaceID = env.SurfaceID
		}
		if env.DeleteSurface != nil && env.DeleteSurface.SurfaceID == "" {
			env.DeleteSurface.SurfaceID = env.SurfaceID
		}
	}

	if strings.HasPrefix(raw, "[") {
		var list []Envelope
		if err := json.Unmarshal([]byte(raw), &list); err != nil || len(list) == 0 {
			return nil, false
		}
		valid := make([]Envelope, 0, len(list))
		for i := range list {
			normalize(&list[i])
			if err := ValidateEnvelope(list[i]); err != nil {
				return nil, false
			}
			valid = append(valid, list[i])
		}
		return valid, true
	}

	var single Envelope
	if err := json.Unmarshal([]byte(raw), &single); err != nil {
		return nil, false
	}
	normalize(&single)
	if err := ValidateEnvelope(single); err != nil {
		return nil, false
	}
	return []Envelope{single}, true
}
