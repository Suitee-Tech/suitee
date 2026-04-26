package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-ai/internal/domain"
	"github.com/oginoino/toca/toca-ai/internal/repository"
)

type SSEEmitter func(eventType string, payload any) error

type ChatService struct {
	deepseek      *DeepseekClient
	mcp           *MCPClient
	prompts       *PromptBuilder
	repo          repository.ConversationRepository
	toolInvRepo   repository.ToolInvocationRepository
	maxIterations int
	maxTokens     int
	build         string
}

func NewChatService(deepseek *DeepseekClient, mcp *MCPClient, prompts *PromptBuilder, repo repository.ConversationRepository, toolInvRepo repository.ToolInvocationRepository, maxIterations int, maxTokens int) *ChatService {
	if maxIterations <= 0 {
		maxIterations = 5
	}
	if maxTokens <= 0 {
		maxTokens = 2048
	}
	return &ChatService{
		deepseek:      deepseek,
		mcp:           mcp,
		prompts:       prompts,
		repo:          repo,
		toolInvRepo:   toolInvRepo,
		maxIterations: maxIterations,
		maxTokens:     maxTokens,
		build:         "toca-ai-2026-04-26",
	}
}

func (s *ChatService) HandleChat(ctx context.Context, session *MCPSession, req domain.ChatRequest, emit SSEEmitter) error {
	tenantID, err := appCtx.RequireTenantID(ctx)
	if err != nil {
		return err
	}
	accountID, err := appCtx.RequireAccountID(ctx)
	if err != nil {
		return err
	}
	userRole, _ := appCtx.GetUserRole(ctx)
	userPermission, _ := appCtx.GetUserPermission(ctx)

	convID := strings.TrimSpace(req.ConversationID)
	if req.Confirm != nil {
		if strings.TrimSpace(req.Confirm.ConversationID) != "" {
			convID = strings.TrimSpace(req.Confirm.ConversationID)
		}
		if convID == "" {
			if emit != nil {
				_ = emit("error", domain.ErrorEvent{Message: "conversation_id é obrigatório para confirmação"})
			}
			return nil
		}
	}

	isNewConversation := false
	if convID == "" {
		isNewConversation = true
		convID = uuid.NewString()
		title := strings.TrimSpace(req.Message)
		if len(title) > 80 {
			title = title[:80]
		}
		_ = s.repo.CreateConversation(ctx, &domain.Conversation{
			ID:        convID,
			TenantID:  tenantID,
			AccountID: accountID,
			Title:     title,
			Metadata:  map[string]any{},
		})
	}

	if req.Confirm == nil {
		userMsgID := uuid.NewString()
		_ = s.repo.CreateMessage(ctx, &domain.Message{
			ID:             userMsgID,
			TenantID:       tenantID,
			ConversationID: convID,
			Role:           domain.RoleUser,
			Content:        req.Message,
		})
	}

	history, _ := s.repo.ListMessages(ctx, convID, tenantID, accountID, 200)
	history = trimHistory(history, 40)

	tools := []DeepseekTool{}
	hasMCP := false
	if session != nil {
		if t, err := s.mcp.ListTools(ctx, session); err == nil {
			tools = t
			hasMCP = true
		} else {
			hasMCP = false
		}
	}
	toolIndex := indexToolsByName(tools)

	if emit != nil {
		_ = emit("message_start", domain.MessageStartEvent{
			ConversationID: convID,
			MCPConnected:   hasMCP,
			ToolsCount:     len(tools),
			Build:          s.build,
		})
	}

	screenLabel, screenPath := screenFieldsFromContext(req.ScreenContext)
	system := DeepseekMessage{Role: "system", Content: s.prompts.SystemPrompt(PromptContext{
		TenantID:       tenantID,
		AccountID:      accountID,
		UserRole:       userRole,
		UserPermission: userPermission,
		ScreenLabel:    screenLabel,
		ScreenPath:     screenPath,
		HasMCP:         hasMCP,
		AvailableTools: tools,
	})}
	messages := make([]DeepseekMessage, 0, len(history)+2)
	messages = append(messages, system)
	for _, m := range history {
		messages = append(messages, toDeepseekMessage(m))
	}
	if req.ScreenContext != nil {
		if b, err := json.Marshal(req.ScreenContext); err == nil && len(b) > 0 {
			messages = append(messages, DeepseekMessage{
				Role:    "system",
				Content: "Contexto da tela atual (use isso para sugerir ações e evitar suposições):\n" + string(b),
			})
		}
	}

	if isNewConversation {
		history, _ = s.repo.ListMessages(ctx, convID, tenantID, accountID, 200)
	}

	if req.Confirm != nil {
		handled := s.tryExecutePendingToolCall(ctx, session, tenantID, accountID, convID, history, messages, toolIndex, *req.Confirm, req.ScreenContext, emit)
		if handled {
			return nil
		}
		if emit != nil {
			_ = emit("error", domain.ErrorEvent{Message: "ação para confirmação não encontrada"})
			_ = emit("done", map[string]any{"conversation_id": convID})
		}
		return nil
	}

	if hasMCP && len(tools) > 0 {
		if extra := s.autoFetchContext(ctx, session, tenantID, accountID, convID, req.Message, req.ScreenContext, emit); strings.TrimSpace(extra) != "" {
			messages = append(messages, DeepseekMessage{Role: "system", Content: extra})
		}
	}

	for iteration := 0; iteration < s.maxIterations; iteration++ {
		assistant, usage, err := s.deepseek.ChatStream(ctx, messages, tools, s.maxTokens, func(text string) {
			if emit == nil || strings.TrimSpace(text) == "" {
				return
			}
			_ = emit("message_delta", domain.MessageDeltaEvent{ConversationID: convID, Content: text})
		})
		if err != nil {
			if emit != nil {
				_ = emit("error", domain.ErrorEvent{Message: err.Error()})
			}
			return nil
		}

		if len(assistant.ToolCalls) == 0 {
			content := sanitizeAssistantOutput(strings.TrimSpace(assistant.Content))
			_ = s.repo.CreateMessage(ctx, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleAssistant,
				Content:        content,
				TokensIn:       usage.PromptTokens,
				TokensOut:      usage.CompletionTokens,
			})
			if emit != nil {
				_ = emit("message", map[string]any{"conversation_id": convID, "content": content})
				_ = emit("done", map[string]any{"conversation_id": convID})
			}
			return nil
		}

		if requiresConfirmation(assistant.ToolCalls, toolIndex) {
			content := strings.TrimSpace(assistant.Content)
			content = appendSuiteeActionBlocksIfMissing(content, assistant.ToolCalls, toolIndex, req.ScreenContext)
			content = sanitizeAssistantOutput(content)

			toolCallsJSON := map[string]any{"tool_calls": assistant.ToolCalls}
			_ = s.repo.CreateMessage(ctx, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleAssistant,
				Content:        content,
				ToolCalls:      toolCallsJSON,
				TokensIn:       usage.PromptTokens,
				TokensOut:      usage.CompletionTokens,
			})

			if emit != nil {
				_ = emit("message", map[string]any{"conversation_id": convID, "content": content})
				_ = emit("done", map[string]any{"conversation_id": convID})
			}
			return nil
		}

		toolCallsJSON := map[string]any{"tool_calls": assistant.ToolCalls}
		_ = s.repo.CreateMessage(ctx, &domain.Message{
			ID:             uuid.NewString(),
			TenantID:       tenantID,
			ConversationID: convID,
			Role:           domain.RoleAssistant,
			Content:        sanitizeAssistantOutput(strings.TrimSpace(assistant.Content)),
			ToolCalls:      toolCallsJSON,
			TokensIn:       usage.PromptTokens,
			TokensOut:      usage.CompletionTokens,
		})

		messages = append(messages, DeepseekMessage{
			Role:      "assistant",
			Content:   assistant.Content,
			ToolCalls: assistant.ToolCalls,
		})

		type toolResult struct {
			callID  string
			name    string
			content string
		}

		results := make([]toolResult, len(assistant.ToolCalls))
		var wg sync.WaitGroup
		for i, tc := range assistant.ToolCalls {
			wg.Add(1)
			go func(i int, tc DeepseekToolCall) {
				defer wg.Done()
				if emit != nil {
					_ = emit("tool_start", domain.ToolEvent{ToolName: tc.Function.Name, ToolCallID: tc.ID})
				}

				args := enrichToolArgsForScreen(tc.Function.Name, parseToolArgs(tc.Function.Arguments), req.ScreenContext)

				start := time.Now()
				out, hasError, _ := s.mcp.CallTool(ctx, session, tc.Function.Name, args)
				duration := time.Since(start)
				preview := strings.TrimSpace(out)
				if len(preview) > 200 {
					preview = preview[:200]
				}
				if emit != nil {
					_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: tc.ID, ResultPreview: preview, HasError: hasError})
				}
				s.recordToolInvocation(ctx, tenantID, accountID, convID, tc.Function.Name, args, preview, !hasError, hasError, int(duration.Milliseconds()))

				results[i] = toolResult{
					callID:  tc.ID,
					name:    tc.Function.Name,
					content: out,
				}
			}(i, tc)
		}
		wg.Wait()

		for _, tr := range results {
			_ = s.repo.CreateMessage(ctx, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleTool,
				Content:        tr.content,
				ToolCallID:     tr.callID,
				ToolName:       tr.name,
			})
			messages = append(messages, DeepseekMessage{
				Role:       "tool",
				ToolCallID: tr.callID,
				Name:       tr.name,
				Content:    tr.content,
			})
		}
	}

	if emit != nil {
		_ = emit("error", domain.ErrorEvent{Message: "max iterations exceeded"})
	}
	return nil
}

func (s *ChatService) autoFetchContext(
	ctx context.Context,
	session *MCPSession,
	tenantID string,
	accountID string,
	conversationID string,
	userMessage string,
	screenContext any,
	emit SSEEmitter,
) string {
	if session == nil {
		return ""
	}
	msg := strings.ToLower(strings.TrimSpace(userMessage))
	if msg == "" {
		return ""
	}
	label := strings.ToLower(screenLabelFromContext(screenContext))

	wantsData := strings.Contains(msg, "listar") ||
		strings.Contains(msg, "liste") ||
		strings.Contains(msg, "mostre") ||
		strings.Contains(msg, "buscar") ||
		strings.Contains(msg, "procure") ||
		strings.Contains(msg, "encontre") ||
		strings.Contains(msg, "recent") ||
		strings.Contains(msg, "últim") ||
		strings.Contains(msg, "ultim") ||
		strings.Contains(msg, "analis") ||
		strings.Contains(msg, "compare") ||
		strings.Contains(msg, "destaque")
	if !wantsData {
		return ""
	}

	limit := 20
	for i := 0; i < len(msg); i++ {
		if msg[i] < '0' || msg[i] > '9' {
			continue
		}
		n := 0
		for i < len(msg) && msg[i] >= '0' && msg[i] <= '9' {
			n = n*10 + int(msg[i]-'0')
			i++
		}
		if n > 0 && n <= 200 {
			limit = n
		}
		break
	}

	toolName := ""
	args := map[string]any{}
	switch {
	case strings.Contains(msg, "lead") || strings.Contains(label, "lead"):
		toolName = "search_leads"
		args["limit"] = limit
	case strings.Contains(msg, "imóve") || strings.Contains(msg, "imove") || strings.Contains(msg, "propriedad") || strings.Contains(label, "imóve") || strings.Contains(label, "imove"):
		toolName = "search_properties"
		args["limit"] = limit
	case strings.Contains(msg, "agenda") || strings.Contains(msg, "compromiss") || strings.Contains(msg, "calend") || strings.Contains(label, "agenda") || strings.Contains(label, "calend"):
		toolName = "get_calendar_events"
		args["limit"] = limit
	case strings.Contains(msg, "pipeline") || strings.Contains(msg, "deal") || strings.Contains(msg, "negocia") || strings.Contains(label, "pipeline") || strings.Contains(label, "negocia"):
		toolName = "get_deals_pipeline"
	}
	if toolName == "" {
		return ""
	}

	if emit != nil {
		_ = emit("tool_start", domain.ToolEvent{ToolName: toolName, ToolCallID: "auto:" + toolName})
	}
	start := time.Now()
	out, hasError, _ := s.mcp.CallTool(ctx, session, toolName, args)
	duration := time.Since(start)
	preview := strings.TrimSpace(out)
	if len(preview) > 200 {
		preview = preview[:200]
	}
	if emit != nil {
		_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: "auto:" + toolName, ResultPreview: preview, HasError: hasError})
	}
	s.recordToolInvocation(ctx, tenantID, accountID, conversationID, toolName, args, preview, !hasError, hasError, int(duration.Milliseconds()))
	if hasError {
		return "Tentei buscar dados reais via MCP com a ferramenta " + toolName + ", mas houve erro. Explique o problema de forma objetiva e proponha um próximo passo."
	}

	return "Dados reais do sistema (MCP) para responder ao pedido do usuário:\n" +
		"- ferramenta: " + toolName + "\n" +
		"- argumentos: " + fmt.Sprintf("%v", args) + "\n" +
		"- saída (JSON/texto):\n" + out + "\n\n" +
		"Instruções:\n" +
		"- Use os dados acima para responder diretamente ao pedido.\n" +
		"- Não descreva capacidades nem pergunte “como posso ajudar?”.\n" +
		"- Se for leads/imóveis, devolva um resumo + 1 bloco suitee_cards com os itens mais relevantes e um ranking claro.\n"
}

func toDeepseekMessage(m domain.Message) DeepseekMessage {
	msg := DeepseekMessage{
		Role:    string(m.Role),
		Content: m.Content,
	}
	if m.Role == domain.RoleTool {
		msg.Role = "tool"
		msg.ToolCallID = m.ToolCallID
		msg.Name = m.ToolName
	}
	if m.Role == domain.RoleAssistant && m.ToolCalls != nil {
		var tcWrapper struct {
			ToolCalls []DeepseekToolCall `json:"tool_calls"`
		}
		b, _ := json.Marshal(m.ToolCalls)
		_ = json.Unmarshal(b, &tcWrapper)
		if len(tcWrapper.ToolCalls) > 0 {
			msg.ToolCalls = tcWrapper.ToolCalls
		}
	}
	return msg
}

func trimHistory(in []domain.Message, max int) []domain.Message {
	if max <= 0 {
		return in
	}
	if len(in) <= max {
		return in
	}
	return in[len(in)-max:]
}

func isFirstTurn(history []domain.Message) bool {
	userCount := 0
	assistantCount := 0
	for _, m := range history {
		switch m.Role {
		case domain.RoleUser:
			userCount++
		case domain.RoleAssistant:
			if strings.TrimSpace(m.Content) != "" {
				assistantCount++
			}
		}
	}
	return userCount == 1 && assistantCount == 0
}

func nonGenericFirstTurnReply(screenContext any, hasMCP bool) string {
	label := screenLabelFromContext(screenContext)
	if label == "" {
		label = "tela atual"
	}
	if hasMCP {
		return "Estou com o contexto de **" + label + "**. Use as ações recomendadas ou diga exatamente o que você quer fazer (ex.: “liste os leads sem corretor”, “mostre meus próximos eventos”, “resuma o pipeline”)."
	}
	return "Estou com o contexto de **" + label + "**, mas não consegui conectar às ferramentas do sistema agora. Diga o objetivo e eu ajudo com o passo a passo."
}

func screenFieldsFromContext(screenContext any) (string, string) {
	m, ok := screenContext.(map[string]any)
	if !ok || m == nil {
		return "", ""
	}
	label, _ := m["label"].(string)
	path, _ := m["path"].(string)
	return strings.TrimSpace(label), strings.TrimSpace(path)
}

func screenLabelFromContext(screenContext any) string {
	label, _ := screenFieldsFromContext(screenContext)
	return label
}

func findFirstStringByKeys(v any, keys map[string]struct{}) string {
	switch t := v.(type) {
	case map[string]any:
		for k := range keys {
			if val, ok := t[k]; ok {
				if s, ok := val.(string); ok && strings.TrimSpace(s) != "" {
					return strings.TrimSpace(s)
				}
			}
		}
		for _, val := range t {
			if s := findFirstStringByKeys(val, keys); s != "" {
				return s
			}
		}
	case []any:
		for _, it := range t {
			if s := findFirstStringByKeys(it, keys); s != "" {
				return s
			}
		}
	}
	return ""
}

func screenLeadIDFromContext(screenContext any) string {
	return findFirstStringByKeys(screenContext, map[string]struct{}{
		"lead_id":        {},
		"leadId":         {},
		"selectedLeadId": {},
		"currentLeadId":  {},
	})
}

func screenPropertyIDFromContext(screenContext any) string {
	return findFirstStringByKeys(screenContext, map[string]struct{}{
		"property_id":        {},
		"propertyId":         {},
		"selectedPropertyId": {},
		"currentPropertyId":  {},
	})
}

func enrichToolArgsForScreen(toolName string, args any, screenContext any) any {
	m, ok := args.(map[string]any)
	if !ok || m == nil {
		return args
	}
	switch strings.TrimSpace(toolName) {
	case "add_lead_note_from_screen", "add_lead_note", "update_lead", "get_lead_by_id":
		if v, _ := m["lead_id"].(string); strings.TrimSpace(v) == "" {
			if id := screenLeadIDFromContext(screenContext); id != "" {
				m["lead_id"] = id
			}
		}
	case "get_property_by_id", "set_property_active_deal":
		if v, _ := m["property_id"].(string); strings.TrimSpace(v) == "" {
			if id := screenPropertyIDFromContext(screenContext); id != "" {
				m["property_id"] = id
			}
		}
	case "link_lead_to_property", "unlink_lead_from_property":
		if v, _ := m["lead_id"].(string); strings.TrimSpace(v) == "" {
			if id := screenLeadIDFromContext(screenContext); id != "" {
				m["lead_id"] = id
			}
		}
		if v, _ := m["property_id"].(string); strings.TrimSpace(v) == "" {
			if id := screenPropertyIDFromContext(screenContext); id != "" {
				m["property_id"] = id
			}
		}
	case "create_deal_from_lead_and_property":
		if v, _ := m["lead_id"].(string); strings.TrimSpace(v) == "" {
			if id := screenLeadIDFromContext(screenContext); id != "" {
				m["lead_id"] = id
			}
		}
		if v, _ := m["property_id"].(string); strings.TrimSpace(v) == "" {
			if id := screenPropertyIDFromContext(screenContext); id != "" {
				m["property_id"] = id
			}
		}
		if _, ok := m["link_interested"]; !ok {
			m["link_interested"] = true
		}
		if _, ok := m["set_active_deal"]; !ok {
			m["set_active_deal"] = true
		}
	}
	return m
}

func isConfirmationMessage(msg string) bool {
	m := strings.TrimSpace(msg)
	if m == "" {
		return false
	}
	m = strings.ToUpper(m)
	return strings.HasPrefix(m, "CONFIRMAR")
}

func indexToolsByName(tools []DeepseekTool) map[string]DeepseekTool {
	m := map[string]DeepseekTool{}
	for _, t := range tools {
		name := strings.TrimSpace(t.Function.Name)
		if name != "" {
			m[name] = t
		}
	}
	return m
}

func toolIsReadOnly(toolName string) bool {
	n := strings.ToLower(strings.TrimSpace(toolName))
	return strings.HasPrefix(n, "get_") ||
		strings.HasPrefix(n, "list_") ||
		strings.HasPrefix(n, "search_") ||
		strings.HasPrefix(n, "find_") ||
		strings.HasPrefix(n, "fetch_")
}

func requiresConfirmation(calls []DeepseekToolCall, toolIndex map[string]DeepseekTool) bool {
	for _, tc := range calls {
		if t, ok := toolIndex[tc.Function.Name]; ok {
			if !t.ReadOnly {
				return true
			}
			continue
		}
		if !toolIsReadOnly(tc.Function.Name) {
			return true
		}
	}
	return false
}

type suiteeAction struct {
	ActionID       string `json:"action_id"`
	ToolName       string `json:"tool_name"`
	Title          string `json:"title"`
	Description    string `json:"description,omitempty"`
	PrimaryLabel   string `json:"primary_label,omitempty"`
	SecondaryLabel string `json:"secondary_label,omitempty"`
	InputsSchema   any    `json:"inputs_schema,omitempty"`
	InputsDefault  any    `json:"inputs_default,omitempty"`
}

func appendSuiteeActionBlocksIfMissing(content string, toolCalls []DeepseekToolCall, toolIndex map[string]DeepseekTool, screenContext any) string {
	if strings.Contains(content, "```suitee_action") {
		return content
	}

	blocks := make([]string, 0, len(toolCalls))
	for _, tc := range toolCalls {
		if t, ok := toolIndex[tc.Function.Name]; ok {
			if t.ReadOnly {
				continue
			}
		} else if toolIsReadOnly(tc.Function.Name) {
			continue
		}

		title := strings.ReplaceAll(strings.TrimSpace(tc.Function.Name), "_", " ")
		if title == "" {
			title = "Executar ação"
		} else {
			title = "Executar " + title
		}

		a := suiteeAction{
			ActionID:       tc.ID,
			ToolName:       tc.Function.Name,
			Title:          title,
			Description:    "Posso executar esta ação no sistema. Revise os campos e confirme para continuar.",
			PrimaryLabel:   "Executar",
			SecondaryLabel: "Editar",
		}
		if t, ok := toolIndex[tc.Function.Name]; ok {
			a.InputsSchema = t.Function.Parameters
		}
		a.InputsDefault = enrichToolArgsForScreen(tc.Function.Name, parseToolArgs(tc.Function.Arguments), screenContext)

		b, _ := json.MarshalIndent(a, "", "  ")
		blocks = append(blocks, "```suitee_action\n"+string(b)+"\n```")
	}

	if len(blocks) == 0 {
		return content
	}
	if strings.TrimSpace(content) == "" {
		return strings.Join(blocks, "\n\n")
	}
	return strings.TrimSpace(content) + "\n\n" + strings.Join(blocks, "\n\n")
}

func (s *ChatService) tryExecutePendingToolCall(
	ctx context.Context,
	session *MCPSession,
	tenantID string,
	accountID string,
	conversationID string,
	history []domain.Message,
	messages []DeepseekMessage,
	toolIndex map[string]DeepseekTool,
	confirm domain.ActionConfirmRequest,
	screenContext any,
	emit SSEEmitter,
) bool {
	pending := findPendingToolCalls(history, toolIndex)
	if len(pending) == 0 {
		return false
	}

	var tc *DeepseekToolCall
	for i := range pending {
		if pending[i].ID == confirm.ActionID {
			tc = &pending[i]
			break
		}
	}
	if tc == nil {
		return false
	}

	args := parseToolArgs(tc.Function.Arguments)
	if confirm.Inputs != nil {
		if m, ok := args.(map[string]any); ok {
			for k, v := range confirm.Inputs {
				m[k] = v
			}
			args = m
		} else {
			args = confirm.Inputs
		}
	}
	args = enrichToolArgsForScreen(tc.Function.Name, args, screenContext)

	if emit != nil {
		_ = emit("tool_start", domain.ToolEvent{ToolName: tc.Function.Name, ToolCallID: tc.ID})
	}
	start := time.Now()
	out, hasError, _ := s.mcp.CallTool(ctx, session, tc.Function.Name, args)
	duration := time.Since(start)
	preview := strings.TrimSpace(out)
	if len(preview) > 200 {
		preview = preview[:200]
	}
	if emit != nil {
		_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: tc.ID, ResultPreview: preview, HasError: hasError})
	}
	s.recordToolInvocation(ctx, tenantID, accountID, conversationID, tc.Function.Name, args, preview, !hasError, hasError, int(duration.Milliseconds()))

	_ = s.repo.CreateMessage(ctx, &domain.Message{
		ID:             uuid.NewString(),
		TenantID:       tenantID,
		ConversationID: conversationID,
		Role:           domain.RoleTool,
		Content:        out,
		ToolCallID:     tc.ID,
		ToolName:       tc.Function.Name,
	})

	messages = append(messages, DeepseekMessage{
		Role:       "tool",
		ToolCallID: tc.ID,
		Name:       tc.Function.Name,
		Content:    out,
	})

	messages = append(messages, DeepseekMessage{
		Role: "system",
		Content: "Instruções: o usuário confirmou a execução da ação proposta anteriormente. " +
			"Responda diretamente com o resultado e próximos passos objetivos. Não cumprimente e não descreva capacidades.",
	})

	assistant, usage, err := s.deepseek.ChatNoTools(ctx, messages, s.maxTokens)
	if err != nil {
		if emit != nil {
			_ = emit("error", domain.ErrorEvent{Message: err.Error()})
		}
		return true
	}

	content := sanitizeAssistantOutput(strings.TrimSpace(assistant.Content))
	_ = s.repo.CreateMessage(ctx, &domain.Message{
		ID:             uuid.NewString(),
		TenantID:       tenantID,
		ConversationID: conversationID,
		Role:           domain.RoleAssistant,
		Content:        content,
		TokensIn:       usage.PromptTokens,
		TokensOut:      usage.CompletionTokens,
	})

	if emit != nil {
		_ = emit("message", map[string]any{"conversation_id": conversationID, "content": content})
		_ = emit("done", map[string]any{"conversation_id": conversationID})
	}
	return true
}

func findPendingToolCalls(history []domain.Message, toolIndex map[string]DeepseekTool) []DeepseekToolCall {
	type wrapper struct {
		ToolCalls []DeepseekToolCall `json:"tool_calls"`
	}

	for i := len(history) - 1; i >= 0; i-- {
		m := history[i]
		if m.Role != domain.RoleAssistant || m.ToolCalls == nil {
			continue
		}

		var w wrapper
		b, _ := json.Marshal(m.ToolCalls)
		_ = json.Unmarshal(b, &w)
		if len(w.ToolCalls) == 0 {
			continue
		}

		if !requiresConfirmation(w.ToolCalls, toolIndex) {
			continue
		}

		executed := false
		for j := i + 1; j < len(history); j++ {
			if history[j].Role != domain.RoleTool {
				continue
			}
			for _, tc := range w.ToolCalls {
				if history[j].ToolCallID == tc.ID {
					executed = true
					break
				}
			}
			if executed {
				break
			}
		}
		if executed {
			continue
		}

		return w.ToolCalls
	}
	return nil
}

func autoToolForUserMessage(msg string) (string, map[string]any) {
	m := strings.ToLower(strings.TrimSpace(msg))
	if m == "" {
		return "", nil
	}

	isQuestion := strings.Contains(m, "?") ||
		strings.Contains(m, "liste") ||
		strings.Contains(m, "listar") ||
		strings.Contains(m, "mostre") ||
		strings.Contains(m, "quais") ||
		strings.Contains(m, "quantos") ||
		strings.Contains(m, "quantas")

	if !isQuestion {
		return "", nil
	}

	if strings.Contains(m, "lead") {
		limit := extractSmallInt(m)
		if limit == 0 {
			limit = 10
		}
		args := map[string]any{"limit": limit}
		if st := extractLeadStatus(m); st != "" {
			args["status"] = st
		}
		return "search_leads", args
	}
	if strings.Contains(m, "imóv") || strings.Contains(m, "imovel") || strings.Contains(m, "imóvel") || strings.Contains(m, "property") {
		limit := extractSmallInt(m)
		if limit == 0 {
			limit = 10
		}
		args := map[string]any{"limit": limit}
		if st := extractPropertyStatus(m); st != "" {
			args["status"] = st
		}
		if t := extractPropertyType(m); t != "" {
			args["type"] = t
		}
		return "search_properties", args
	}
	if strings.Contains(m, "agenda") || strings.Contains(m, "calend") || strings.Contains(m, "visita") || strings.Contains(m, "reuni") {
		limit := extractSmallInt(m)
		if limit == 0 {
			limit = 10
		}
		return "get_calendar_events", map[string]any{"limit": limit}
	}
	if strings.Contains(m, "deal") || strings.Contains(m, "esteira") || strings.Contains(m, "pipeline") || strings.Contains(m, "negoci") {
		return "get_deals_pipeline", map[string]any{}
	}

	return "", nil
}

func extractLeadStatus(m string) string {
	switch {
	case strings.Contains(m, "status novo") || strings.Contains(m, "leads novos") || strings.Contains(m, "novos"):
		return "novo"
	case strings.Contains(m, "contato"):
		return "contato"
	case strings.Contains(m, "agend"):
		return "agendado"
	default:
		return ""
	}
}

func extractPropertyStatus(m string) string {
	switch {
	case strings.Contains(m, "available") || strings.Contains(m, "dispon") || strings.Contains(m, "livre"):
		return "available"
	case strings.Contains(m, "sold") || strings.Contains(m, "vend"):
		return "sold"
	case strings.Contains(m, "rented") || strings.Contains(m, "alug"):
		return "rented"
	default:
		return ""
	}
}

func extractPropertyType(m string) string {
	switch {
	case strings.Contains(m, "apto") || strings.Contains(m, "apart"):
		return "apartment"
	case strings.Contains(m, "casa"):
		return "house"
	case strings.Contains(m, "comercial") || strings.Contains(m, "loja") || strings.Contains(m, "sala"):
		return "commercial"
	default:
		return ""
	}
}

func extractSmallInt(s string) int {
	n := 0
	for _, r := range s {
		if unicode.IsDigit(r) {
			n = n*10 + int(r-'0')
			if n > 50 {
				return 50
			}
		} else if n > 0 {
			break
		}
	}
	return n
}

func mustJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	return string(b)
}

func parseToolArgs(raw string) any {
	if strings.TrimSpace(raw) == "" {
		return map[string]any{}
	}
	var obj any
	if err := json.Unmarshal([]byte(raw), &obj); err != nil {
		return map[string]any{}
	}
	return obj
}

func (s *ChatService) recordToolInvocation(ctx context.Context, tenantID, accountID, conversationID, toolName string, args any, preview string, success bool, hasError bool, durationMS int) {
	if s == nil || s.toolInvRepo == nil {
		return
	}
	argsMap := map[string]any{}
	if m, ok := args.(map[string]any); ok && m != nil {
		argsMap = m
	}
	_ = s.toolInvRepo.Create(ctx, &domain.ToolInvocation{
		ID:             uuid.NewString(),
		ConversationID: conversationID,
		TenantID:       tenantID,
		AccountID:      accountID,
		ToolName:       toolName,
		Args:           argsMap,
		ResultPreview:  preview,
		Success:        success,
		HasError:       hasError,
		DurationMS:     durationMS,
	})
}

func sanitizeAssistantOutput(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return s
	}

	var b strings.Builder
	b.Grow(len(s))
	for len(s) > 0 {
		r, size := utf8.DecodeRuneInString(s)
		s = s[size:]
		if r == utf8.RuneError && size == 1 {
			continue
		}
		if isEmojiRune(r) {
			continue
		}
		if r == '\uFE0F' {
			continue
		}
		b.WriteRune(r)
	}
	return strings.TrimSpace(b.String())
}

func isEmojiRune(r rune) bool {
	switch {
	case r >= 0x1F300 && r <= 0x1FAFF:
		return true
	case r >= 0x2600 && r <= 0x27BF:
		return true
	default:
		return false
	}
}

func looksLikeGenericAssistantReply(s string) bool {
	x := strings.ToLower(s)
	return strings.Contains(x, "como posso") ||
		strings.Contains(x, "bem-vindo") ||
		strings.Contains(x, "bem vindo") ||
		strings.Contains(x, "aqui estão algumas coisas que posso fazer") ||
		strings.Contains(x, "estou aqui para ajudar") ||
		strings.Contains(x, "sou a") && strings.Contains(x, "intelligence") ||
		strings.Contains(x, "posso fazer") ||
		strings.Contains(x, "o que você precisa") ||
		strings.Contains(x, "posso te ajudar") ||
		strings.Contains(x, "posso ajudar")
}

func stripAssistantBoilerplate(s string) string {
	lines := strings.Split(s, "\n")
	out := make([]string, 0, len(lines))
	inCapabilities := false

	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" {
			if inCapabilities {
				continue
			}
			out = append(out, "")
			continue
		}

		low := strings.ToLower(line)
		if len(out) == 0 {
			if strings.HasPrefix(low, "olá") || strings.HasPrefix(low, "oi") || strings.HasPrefix(low, "bom dia") || strings.HasPrefix(low, "boa tarde") || strings.HasPrefix(low, "boa noite") {
				continue
			}
			if strings.Contains(low, "bem-vindo") || strings.Contains(low, "bem vindo") {
				continue
			}
			if strings.Contains(low, "sou a suitee") || strings.Contains(low, "sou seu assistente") || strings.Contains(low, "seu assistente operacional") {
				continue
			}
		}

		if strings.Contains(low, "como posso ajudar") || strings.Contains(low, "o que você gostaria de fazer") || strings.Contains(low, "aqui estão algumas coisas que posso fazer") {
			inCapabilities = true
			continue
		}

		if inCapabilities {
			if strings.HasPrefix(line, "-") || strings.HasPrefix(line, "•") || strings.HasPrefix(line, "—") {
				continue
			}
			if strings.Contains(low, "consultas") || strings.Contains(low, "relat") || strings.Contains(low, "ações") || strings.Contains(low, "operacion") {
				continue
			}
			if strings.Contains(low, "pode me perguntar") {
				continue
			}
			inCapabilities = false
		}

		out = append(out, raw)
	}

	return strings.TrimSpace(strings.Join(out, "\n"))
}

func summarizeToolResult(toolName, output, userMessage string) (string, bool) {
	var obj map[string]any
	if err := json.Unmarshal([]byte(output), &obj); err != nil {
		return "Não consegui interpretar a resposta da ferramenta. Tente novamente.", true
	}

	data, _ := obj["data"]
	meta, _ := obj["meta"].(map[string]any)

	switch toolName {
	case "search_leads":
		total := intFromAny(meta["total"])
		if total == 0 {
			return "Não encontrei leads para esse filtro. Se quiser, posso listar por outro status (ex.: novo, contato, agendado) ou criar um lead agora.", true
		}
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Encontrei leads, mas não consegui listar os itens retornados. Quer que eu tente novamente com outro limite?", true
		}
		block := suiteeCardsBlock{
			Title: "Leads",
			Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
		}
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			id := firstString(m, "id")
			name := firstString(m, "name", "full_name", "title")
			status := firstString(m, "status", "stage")
			assignee := firstString(m, "assignee_name", "broker_name", "owner_name")
			phone := firstString(m, "phone", "whatsapp")

			sub := strings.TrimSpace(assignee)
			if sub == "" && phone != "" {
				sub = phone
			}
			badges := make([]string, 0, 3)
			if status != "" {
				badges = append(badges, status)
			}
			if assignee != "" {
				badges = append(badges, assignee)
			}

			openPath := ""
			if id != "" {
				openPath = "/leads/" + id
			}
			copyText := strings.TrimSpace(name)
			if phone != "" {
				copyText += " — " + phone
			}
			actionPrompt := "Sugira os próximos 3 passos para o lead \"" + strings.TrimSpace(name) + "\" com base no status atual."

			block.Items = append(block.Items, suiteeCardItem{
				Key:         id,
				Title:       strings.TrimSpace(name),
				Subtitle:    sub,
				Badges:      badges,
				OpenPath:    openPath,
				Copy:        copyText,
				ActionPrompt: actionPrompt,
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei leads, mas não consegui montar a lista. Quer que eu tente novamente com outro limite?", true
		}
		return mustSuiteeCards(block), true

	case "search_properties":
		total := intFromAny(meta["total"])
		if total == 0 {
			return "Não encontrei imóveis para esse filtro. Se quiser, posso buscar por tipo/status diferentes ou cadastrar um imóvel.", true
		}
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Encontrei imóveis, mas não consegui listar os itens retornados. Quer que eu tente novamente com outro filtro?", true
		}
		block := suiteeCardsBlock{
			Title: "Imóveis",
			Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
		}
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			id := firstString(m, "id")
			title := firstString(m, "title", "name", "reference", "code")
			status := firstString(m, "status")
			pType := firstString(m, "type", "property_type")
			price := firstString(m, "price", "value")

			badges := make([]string, 0, 3)
			if pType != "" {
				badges = append(badges, pType)
			}
			if status != "" {
				badges = append(badges, status)
			}
			sub := strings.TrimSpace(price)

			openPath := ""
			if id != "" {
				openPath = "/imoveis/" + id
			}
			copyText := strings.TrimSpace(title)
			actionPrompt := "Resuma os pontos fortes do imóvel \"" + strings.TrimSpace(title) + "\" e sugira o melhor próximo passo comercial."

			block.Items = append(block.Items, suiteeCardItem{
				Key:         id,
				Title:       strings.TrimSpace(title),
				Subtitle:    sub,
				Badges:      badges,
				OpenPath:    openPath,
				Copy:        copyText,
				ActionPrompt: actionPrompt,
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei imóveis, mas não consegui montar a lista. Quer que eu refine por tipo/status?", true
		}
		return mustSuiteeCards(block), true

	case "get_calendar_events":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei compromissos na agenda para esse período/limite. Quer que eu busque com um limite maior?", true
		}
		block := suiteeCardsBlock{
			Title: "Agenda",
			Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
		}
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			title := firstString(m, "title", "name", "summary")
			start := firstString(m, "start_at", "start", "starts_at", "date")
			sub := strings.TrimSpace(start)
			copyText := strings.TrimSpace(title)
			if start != "" {
				copyText = strings.TrimSpace(start) + " — " + strings.TrimSpace(title)
			}
			actionPrompt := "Sugira um texto curto para confirmar este compromisso com o cliente: " + copyText

			block.Items = append(block.Items, suiteeCardItem{
				Key:         firstString(m, "id"),
				Title:       strings.TrimSpace(title),
				Subtitle:    sub,
				Badges:      nil,
				OpenPath:    "/agenda",
				Copy:        copyText,
				ActionPrompt: actionPrompt,
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei eventos na agenda, mas não consegui montar a lista. Quer que eu tente novamente com outro limite?", true
		}
		return mustSuiteeCards(block), true

	case "get_deals_pipeline":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei deals no pipeline com esse filtro. Quer que eu busque sem filtro de status?", true
		}
		block := suiteeCardsBlock{
			Title: "Pipeline",
			Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
		}
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			id := firstString(m, "id")
			title := firstString(m, "title", "name", "customer_name")
			stage := firstString(m, "stage", "status")
			value := firstString(m, "value", "amount", "total_value")

			badges := make([]string, 0, 2)
			if stage != "" {
				badges = append(badges, stage)
			}
			sub := strings.TrimSpace(value)

			openPath := "/esteira"
			if id != "" {
				openPath = "/esteira/deals/" + id
			}
			copyText := strings.TrimSpace(title)
			if stage != "" {
				copyText += " — " + stage
			}
			if value != "" {
				copyText += " — " + value
			}
			actionPrompt := "Sugira a próxima ação mais provável para avançar este deal: \"" + strings.TrimSpace(title) + "\"."

			block.Items = append(block.Items, suiteeCardItem{
				Key:         id,
				Title:       strings.TrimSpace(title),
				Subtitle:    sub,
				Badges:      badges,
				OpenPath:    openPath,
				Copy:        copyText,
				ActionPrompt: actionPrompt,
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei deals no pipeline, mas não consegui montar a lista. Quer que eu tente novamente com outro filtro?", true
		}
		return mustSuiteeCards(block), true
	}

	_ = userMessage
	return "A ferramenta retornou dados. Quer que eu resuma os principais itens?", false
}

func firstString(m map[string]any, keys ...string) string {
	if m == nil {
		return ""
	}
	for _, k := range keys {
		v, ok := m[k]
		if !ok || v == nil {
			continue
		}
		switch t := v.(type) {
		case string:
			if strings.TrimSpace(t) != "" {
				return strings.TrimSpace(t)
			}
		case float64:
			if t != 0 {
				return strings.TrimSpace(fmt.Sprintf("%.0f", t))
			}
		case int:
			if t != 0 {
				return strings.TrimSpace(fmt.Sprintf("%d", t))
			}
		case int64:
			if t != 0 {
				return strings.TrimSpace(fmt.Sprintf("%d", t))
			}
		}
	}
	return ""
}

type suiteeCardItem struct {
	Key          string   `json:"key,omitempty"`
	Title        string   `json:"title"`
	Subtitle     string   `json:"subtitle,omitempty"`
	Badges       []string `json:"badges,omitempty"`
	OpenPath     string   `json:"open_path,omitempty"`
	Copy         string   `json:"copy,omitempty"`
	ActionPrompt string   `json:"action_prompt,omitempty"`
}

type suiteeCardsBlock struct {
	Title string          `json:"title,omitempty"`
	Items []suiteeCardItem `json:"items"`
}

func mustSuiteeCards(block suiteeCardsBlock) string {
	b, err := json.Marshal(block)
	if err != nil {
		return "Não consegui montar o resultado visual. Tente novamente."
	}
	return "```suitee_cards\n" + string(b) + "\n```"
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func intFromAny(v any) int {
	switch t := v.(type) {
	case float64:
		return int(t)
	case int:
		return t
	case int64:
		return int(t)
	case string:
		n := 0
		for _, r := range t {
			if unicode.IsDigit(r) {
				n = n*10 + int(r-'0')
				continue
			}
			break
		}
		return n
	default:
		return 0
	}
}
