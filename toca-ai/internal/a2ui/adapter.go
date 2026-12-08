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
		block, ok := parseCardsBlockPayload(strings.TrimSpace(m[1]))
		if !ok || len(block.Items) == 0 {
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

func parseCardsBlockPayload(raw string) (CardsBlock, bool) {
	if raw == "" {
		return CardsBlock{}, false
	}
	var block CardsBlock
	if err := json.Unmarshal([]byte(raw), &block); err == nil && len(block.Items) > 0 {
		for i := range block.Items {
			normalizeCardItem(&block.Items[i])
		}
		return block, true
	}
	var rawItems []map[string]any
	if err := json.Unmarshal([]byte(raw), &rawItems); err != nil || len(rawItems) == 0 {
		return CardsBlock{}, false
	}
	items := make([]CardItem, 0, len(rawItems))
	for _, m := range rawItems {
		item := cardItemFromMap(m)
		if strings.TrimSpace(item.Title) != "" {
			items = append(items, item)
		}
	}
	if len(items) == 0 {
		return CardsBlock{}, false
	}
	return CardsBlock{Items: items}, true
}

func normalizeCardItem(item *CardItem) {
	if strings.TrimSpace(item.Title) == "" && strings.TrimSpace(item.Key) != "" {
		item.Title = item.Key
	}
}

func stringFromAny(v any) string {
	switch x := v.(type) {
	case string:
		return strings.TrimSpace(x)
	case float64:
		return fmt.Sprintf("%.0f", x)
	case int:
		return fmt.Sprintf("%d", x)
	default:
		return ""
	}
}

func cardItemFromMap(m map[string]any) CardItem {
	item := CardItem{
		Key:          firstNonEmptyStr(stringFromAny(m["key"]), stringFromAny(m["id"])),
		Title:        firstNonEmptyStr(stringFromAny(m["title"]), stringFromAny(m["name"])),
		Subtitle:     firstNonEmptyStr(stringFromAny(m["subtitle"]), stringFromAny(m["neighborhood"]), stringFromAny(m["city"])),
		StatusColor:  firstNonEmptyStr(stringFromAny(m["status_color"]), stringFromAny(m["statusColor"])),
		OpenPath:     firstNonEmptyStr(stringFromAny(m["open_path"]), stringFromAny(m["openPath"])),
		Copy:         stringFromAny(m["copy"]),
		ActionPrompt: firstNonEmptyStr(stringFromAny(m["action_prompt"]), stringFromAny(m["actionPrompt"])),
	}
	if badgesRaw, ok := m["badges"].([]any); ok {
		for _, b := range badgesRaw {
			if s := stringFromAny(b); s != "" {
				item.Badges = append(item.Badges, s)
			}
		}
	} else {
		for _, k := range []string{"type", "status", "badge"} {
			if s := stringFromAny(m[k]); s != "" {
				item.Badges = append(item.Badges, s)
			}
		}
	}
	if metaRaw, ok := m["metadata"].([]any); ok {
		for _, entry := range metaRaw {
			if em, ok := entry.(map[string]any); ok {
				kind := stringFromAny(em["kind"])
				val := stringFromAny(em["value"])
				if kind != "" && val != "" {
					item.Metadata = append(item.Metadata, CardMetadata{Kind: kind, Value: val})
				}
			}
		}
	} else if price := firstNonEmptyStr(stringFromAny(m["price"]), stringFromAny(m["valor"]), stringFromAny(m["value"])); price != "" {
		item.Metadata = append(item.Metadata, CardMetadata{Kind: "currency", Value: price})
	}
	return item
}

func firstNonEmptyStr(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func normalizeToneValue(tone string) string {
	switch strings.ToLower(strings.TrimSpace(tone)) {
	case "ok", "success", "positive", "green":
		return "ok"
	case "warning", "warn", "yellow":
		return "warning"
	case "critical", "error", "danger", "red":
		return "critical"
	case "info", "neutral", "muted", "default":
		return "info"
	default:
		return tone
	}
}

func normalizeComponentFields(comp map[string]any) {
	if comp == nil {
		return
	}
	name := stringFromAny(comp["component"])
	switch name {
	case "SuiteeMetricCard":
		if stringFromAny(comp["label"]) == "" {
			if title := stringFromAny(comp["title"]); title != "" {
				comp["label"] = title
			}
		}
		if stringFromAny(comp["change"]) == "" {
			if sub := stringFromAny(comp["subtitle"]); sub != "" {
				comp["change"] = sub
			}
		}
		if tone := stringFromAny(comp["tone"]); tone != "" {
			comp["tone"] = normalizeToneValue(tone)
		}
		if _, ok := comp["value"]; !ok {
			comp["value"] = "—"
		}
	case "Button":
		normalizeButtonAction(comp)
	case "SuiteePropertyCard":
		if op := stringFromAny(comp["open_path"]); op != "" && stringFromAny(comp["openPath"]) == "" {
			comp["openPath"] = op
		}
		if sc := stringFromAny(comp["status_color"]); sc != "" && stringFromAny(comp["statusColor"]) == "" {
			comp["statusColor"] = sc
		}
		if ap := stringFromAny(comp["action_prompt"]); ap != "" && stringFromAny(comp["actionPrompt"]) == "" {
			comp["actionPrompt"] = ap
		}
	}
}

func stringSliceFromAny(v any) ([]string, bool) {
	raw, ok := v.([]any)
	if !ok || len(raw) == 0 {
		return nil, false
	}
	out := make([]string, 0, len(raw))
	for _, entry := range raw {
		s := stringFromAny(entry)
		if s == "" {
			return nil, false
		}
		out = append(out, s)
	}
	return out, true
}

func normalizeTabsAndComponents(comps []map[string]any) []map[string]any {
	if len(comps) == 0 {
		return comps
	}
	synthesized := make([]map[string]any, 0)
	for idx, comp := range comps {
		if comp == nil {
			continue
		}
		normalizeComponentFields(comp)
		compName := stringFromAny(comp["component"])
		compID := firstNonEmptyStr(stringFromAny(comp["id"]), fmt.Sprintf("comp_%d", idx))
		switch compName {
		case "Tabs":
			rawTabs, hasItems := comp["items"].([]any)
			if !hasItems || len(rawTabs) == 0 {
				rawTabs, _ = comp["tabs"].([]any)
			}
			if len(rawTabs) > 0 {
				normItems := make([]map[string]any, 0, len(rawTabs))
				for i, entry := range rawTabs {
					m, ok := entry.(map[string]any)
					if !ok || m == nil {
						continue
					}
					tabID := firstNonEmptyStr(stringFromAny(m["id"]), fmt.Sprintf("tab_%d", i))
					label := firstNonEmptyStr(stringFromAny(m["label"]), stringFromAny(m["title"]), tabID)
					child := stringFromAny(m["child"])
					if child == "" {
						if kids, ok := stringSliceFromAny(m["children"]); ok {
							if len(kids) == 1 {
								child = kids[0]
							} else {
								colID := fmt.Sprintf("%s_%s_col", compID, tabID)
								synthesized = append(synthesized, map[string]any{
									"id":        colID,
									"component": "Column",
									"children":  kids,
								})
								child = colID
							}
						}
					}
					normItems = append(normItems, map[string]any{
						"id":    tabID,
						"label": label,
						"child": child,
					})
				}
				comp["items"] = normItems
			}
			delete(comp, "tabs")
		case "List":
			if _, hasChildren := comp["children"]; !hasChildren {
				if ids, ok := stringSliceFromAny(comp["items"]); ok {
					comp["children"] = ids
					delete(comp, "items")
				}
			}
		}
	}
	if len(synthesized) > 0 {
		comps = append(comps, synthesized...)
	}
	return comps
}

func normalizeButtonAction(comp map[string]any) {
	act, ok := comp["action"].(map[string]any)
	if !ok || act == nil {
		return
	}
	rawName := strings.TrimSpace(stringFromAny(act["name"]))
	switch strings.ToLower(rawName) {
	case "navigate", "open", "open_url", "go_to", "view", "view_details":
		act["name"] = "open_path"
	case "prompt", "followup", "ask":
		act["name"] = "send_prompt"
	case "copy_text":
		act["name"] = "copy"
	}

	ctxMap, _ := act["context"].(map[string]any)
	if ctxMap == nil {
		ctxMap = map[string]any{}
	}
	if cp := stringFromAny(act["contextPath"]); strings.HasPrefix(cp, "/") {
		if _, hasOpen := ctxMap["openPath"]; !hasOpen {
			if _, hasPath := ctxMap["path"]; !hasPath {
				ctxMap["openPath"] = cp
			}
		}
	}
	for _, k := range []string{"openPath", "open_path", "path", "url", "href", "route", "prompt", "query", "text"} {
		if v := stringFromAny(act[k]); v != "" {
			targetKey := k
			if k == "open_path" || k == "url" || k == "href" || k == "route" {
				targetKey = "openPath"
			}
			if _, exists := ctxMap[targetKey]; !exists {
				ctxMap[targetKey] = v
			}
		}
	}
	if len(ctxMap) > 0 {
		act["context"] = ctxMap
	}
}

func promoteShorthandA2UIComponent(raw map[string]any, idx int) (map[string]any, bool) {
	if raw == nil {
		return nil, false
	}
	compName := firstNonEmptyStr(stringFromAny(raw["component"]), stringFromAny(raw["type"]))
	if compName == "" {
		return nil, false
	}
	comp := map[string]any{
		"id":        firstNonEmptyStr(stringFromAny(raw["id"]), fmt.Sprintf("comp_%d", idx)),
		"component": compName,
	}
	if props, ok := raw["props"].(map[string]any); ok {
		for k, v := range props {
			comp[k] = v
		}
	}
	for k, v := range raw {
		if k == "type" || k == "props" {
			continue
		}
		if _, exists := comp[k]; !exists {
			comp[k] = v
		}
	}
	normalizeComponentFields(comp)
	return comp, true
}

func parseShorthandEnvelopes(raw string, fallbackSurfaceID string) ([]Envelope, bool) {
	var list []map[string]any
	explicitSurfaceID := ""
	explicitTitle := ""
	if strings.HasPrefix(raw, "[") {
		if err := json.Unmarshal([]byte(raw), &list); err != nil || len(list) == 0 {
			return nil, false
		}
	} else if strings.HasPrefix(raw, "{") {
		var single map[string]any
		if err := json.Unmarshal([]byte(raw), &single); err != nil {
			return nil, false
		}
		explicitSurfaceID = stringFromAny(single["surfaceId"])
		explicitTitle = stringFromAny(single["title"])
		if rawComps, ok := single["components"].([]any); ok && len(rawComps) > 0 {
			for _, c := range rawComps {
				if cm, ok := c.(map[string]any); ok {
					list = append(list, cm)
				}
			}
		} else {
			list = []map[string]any{single}
		}
	} else {
		return nil, false
	}

	components := make([]map[string]any, 0, len(list))
	childIDs := make([]string, 0, len(list))
	allMetrics := len(list) > 0
	for i, item := range list {
		comp, ok := promoteShorthandA2UIComponent(item, i)
		if !ok {
			return nil, false
		}
		if stringFromAny(comp["component"]) != "SuiteeMetricCard" {
			allMetrics = false
		}
		components = append(components, comp)
		childIDs = append(childIDs, stringFromAny(comp["id"]))
	}

	components = normalizeTabsAndComponents(components)

	hasRoot := false
	for _, c := range components {
		if stringFromAny(c["id"]) == "root" {
			hasRoot = true
			break
		}
	}
	if !hasRoot {
		rootComp := "Column"
		if allMetrics && len(childIDs) > 1 && len(childIDs) <= 4 {
			rootComp = "Row"
		}
		components = append([]map[string]any{{
			"id":        "root",
			"component": rootComp,
			"children":  childIDs,
		}}, components...)
	}

	sid := firstNonEmptyStr(explicitSurfaceID, strings.TrimSpace(fallbackSurfaceID), "ai-shorthand")
	envelopes := []Envelope{
		{
			Version:   ProtocolVersion,
			CatalogID: CatalogID,
			SurfaceID: sid,
			CreateSurface: &CreateSurface{
				SurfaceID: sid,
				CatalogID: CatalogID,
				Title:     explicitTitle,
			},
		},
		{
			Version:   ProtocolVersion,
			CatalogID: CatalogID,
			SurfaceID: sid,
			UpdateComponents: &UpdateComponents{
				SurfaceID:  sid,
				Components: components,
			},
		},
	}
	for _, env := range envelopes {
		if err := ValidateEnvelope(env); err != nil {
			return nil, false
		}
	}
	return envelopes, true
}

func parseA2UIJSONEnvelopes(raw string, fallbackSurfaceID string) ([]Envelope, bool) {
	if raw == "" {
		return nil, false
	}

	resolvedSID := fallbackSurfaceID
	normalize := func(env *Envelope) {
		if env.Version == "" {
			env.Version = ProtocolVersion
		}
		if env.CatalogID == "" {
			env.CatalogID = CatalogID
		}
		if strings.TrimSpace(env.SurfaceID) != "" {
			resolvedSID = strings.TrimSpace(env.SurfaceID)
		} else {
			env.SurfaceID = resolvedSID
		}
		if env.CreateSurface != nil {
			if env.CreateSurface.SurfaceID == "" {
				env.CreateSurface.SurfaceID = env.SurfaceID
			}
			if env.CreateSurface.CatalogID == "" {
				env.CreateSurface.CatalogID = CatalogID
			}
		}
		if env.UpdateComponents != nil {
			if env.UpdateComponents.SurfaceID == "" {
				env.UpdateComponents.SurfaceID = env.SurfaceID
			}
			env.UpdateComponents.Components = normalizeTabsAndComponents(env.UpdateComponents.Components)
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
		if err := json.Unmarshal([]byte(raw), &list); err == nil && len(list) > 0 {
			valid := make([]Envelope, 0, len(list))
			allValid := true
			for i := range list {
				normalize(&list[i])
				if err := ValidateEnvelope(list[i]); err != nil {
					allValid = false
					break
				}
				valid = append(valid, list[i])
			}
			if allValid && len(valid) > 0 {
				return valid, true
			}
		}
		return parseShorthandEnvelopes(raw, fallbackSurfaceID)
	}

	var single Envelope
	if err := json.Unmarshal([]byte(raw), &single); err == nil {
		normalize(&single)
		if err := ValidateEnvelope(single); err == nil {
			return []Envelope{single}, true
		}
	}
	return parseShorthandEnvelopes(raw, fallbackSurfaceID)
}
