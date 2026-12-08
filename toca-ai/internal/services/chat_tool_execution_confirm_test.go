package services

import (
	"testing"

	"github.com/oginoino/toca/toca-ai/internal/domain"
)

func TestFindMatchingPendingAction_ResolvesProseSuiteeAction(t *testing.T) {
	history := []domain.Message{
		{
			Role: domain.RoleAssistant,
			Content: "Revise:\n```suitee_action\n" +
				`{"action_id":"deal-status-update-1","tool_name":"update_deal_status","title":"Atualizar etapa","inputs_default":{"deal_id":"d-1","status":"CONTRACT"}}` +
				"\n```",
		},
	}
	toolIndex := map[string]DeepseekTool{
		"update_deal_status": {ReadOnly: false, Function: DeepseekToolFunction{Name: "update_deal_status"}},
	}

	matched, ok := findMatchingPendingAction(history, "deal-status-update-1", toolIndex, nil)
	if !ok {
		t.Fatal("expected prose suitee_action block to match confirmation action_id")
	}
	if !matched.isProseAction {
		t.Fatal("expected isProseAction=true")
	}
	if matched.toolCall.Function.Name != "update_deal_status" {
		t.Fatalf("unexpected tool: %s", matched.toolCall.Function.Name)
	}

	if _, ok := findMatchingPendingAction(history, "unlisted-tool-action", toolIndex, nil); ok {
		t.Fatal("expected unknown action_id not to match")
	}
}

func TestFindMatchingPendingAction_ResolvesSecondPartialNativeToolCall(t *testing.T) {
	history := []domain.Message{
		{
			Role: domain.RoleAssistant,
			ToolCalls: map[string]any{
				"tool_calls": []map[string]any{
					{"id": "call_1", "type": "function", "function": map[string]any{"name": "create_lead", "arguments": `{"name":"A"}`}},
					{"id": "call_2", "type": "function", "function": map[string]any{"name": "update_deal_status", "arguments": `{"deal_id":"d1","status":"CONTRACT"}`}},
				},
			},
		},
		{
			Role:       domain.RoleTool,
			ToolCallID: "call_1",
			ToolName:   "create_lead",
			Content:    `{"ok":true}`,
		},
	}
	toolIndex := map[string]DeepseekTool{
		"create_lead":        {ReadOnly: false, Function: DeepseekToolFunction{Name: "create_lead"}},
		"update_deal_status": {ReadOnly: false, Function: DeepseekToolFunction{Name: "update_deal_status"}},
	}

	if _, ok := findMatchingPendingAction(history, "call_1", toolIndex, nil); ok {
		t.Fatal("call_1 already executed and must not stay pending")
	}
	matched, ok := findMatchingPendingAction(history, "call_2", toolIndex, nil)
	if !ok || matched.toolCall.Function.Name != "update_deal_status" {
		t.Fatalf("expected remaining call_2 to remain confirmable, got ok=%v matched=%#v", ok, matched)
	}
}

func TestFindMatchingPendingAction_RejectsAlreadyExecutedProseAction(t *testing.T) {
	history := []domain.Message{
		{
			Role: domain.RoleAssistant,
			Content: "Revise:\n```suitee_action\n" +
				`{"action_id":"deal-status-update-1","tool_name":"update_deal_status","title":"Atualizar etapa","inputs_default":{"deal_id":"d-1","status":"CONTRACT"}}` +
				"\n```",
		},
		{
			Role:       domain.RoleTool,
			ToolCallID: "deal-status-update-1",
			ToolName:   "update_deal_status",
			Content:    `{"ok":true}`,
		},
	}
	toolIndex := map[string]DeepseekTool{
		"update_deal_status": {ReadOnly: false, Function: DeepseekToolFunction{Name: "update_deal_status"}},
	}
	if _, ok := findMatchingPendingAction(history, "deal-status-update-1", toolIndex, nil); ok {
		t.Fatal("already executed prose suitee_action must not match again on replay")
	}
}
