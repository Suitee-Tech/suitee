package service

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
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
	maxIterations int
	maxTokens     int
	build         string
}

func NewChatService(deepseek *DeepseekClient, mcp *MCPClient, prompts *PromptBuilder, repo repository.ConversationRepository, maxIterations int, maxTokens int) *ChatService {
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

	convID := strings.TrimSpace(req.ConversationID)
	if convID == "" {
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

	userMsgID := uuid.NewString()
	_ = s.repo.CreateMessage(ctx, &domain.Message{
		ID:             userMsgID,
		TenantID:       tenantID,
		ConversationID: convID,
		Role:           domain.RoleUser,
		Content:        req.Message,
	})

	history, _ := s.repo.ListMessages(ctx, convID, tenantID, accountID, 200)
	history = trimHistory(history, 40)
	isFirstTurn := isFirstTurn(history)

	tools := []DeepseekTool{}
	hasMCP := session != nil
	if session != nil {
		if t, err := s.mcp.ListTools(ctx, session); err == nil {
			tools = t
		} else {
			hasMCP = false
		}
	}

	if emit != nil {
		_ = emit("message_start", domain.MessageStartEvent{
			ConversationID: convID,
			MCPConnected:   hasMCP,
			ToolsCount:     len(tools),
			Build:          s.build,
		})
	}

	system := DeepseekMessage{Role: "system", Content: s.prompts.SystemPrompt(tenantID, accountID, hasMCP)}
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

	if hasMCP && isConfirmationMessage(req.Message) {
		if handled := s.tryExecutePendingToolCalls(ctx, session, tenantID, accountID, convID, history, messages, emit); handled {
			return nil
		}
	}

	autoTriggered := false
	autoSummary := ""
	autoForce := false

	if hasMCP {
		if toolName, args := autoToolForUserMessage(req.Message); toolName != "" {
			autoTriggered = true
			callID := "auto_" + uuid.NewString()
			tc := DeepseekToolCall{
				ID:   callID,
				Type: "function",
				Function: DeepseekToolCallFunc{
					Name:      toolName,
					Arguments: mustJSON(args),
				},
			}

			_ = s.repo.CreateMessage(ctx, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleAssistant,
				Content:        "",
				ToolCalls:      map[string]any{"tool_calls": []DeepseekToolCall{tc}},
			})
			messages = append(messages, DeepseekMessage{
				Role:      "assistant",
				Content:   "",
				ToolCalls: []DeepseekToolCall{tc},
			})

			if emit != nil {
				_ = emit("tool_start", domain.ToolEvent{ToolName: toolName, ToolCallID: callID})
			}
			out, hasError, _ := s.mcp.CallTool(ctx, session, toolName, args)
			preview := strings.TrimSpace(out)
			if len(preview) > 200 {
				preview = preview[:200]
			}
			if emit != nil {
				_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: callID, ResultPreview: preview, HasError: hasError})
			}

			_ = s.repo.CreateMessage(ctx, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleTool,
				Content:        out,
				ToolCallID:     callID,
				ToolName:       toolName,
			})
			messages = append(messages, DeepseekMessage{
				Role:       "tool",
				ToolCallID: callID,
				Name:       toolName,
				Content:    out,
			})

			autoSummary, autoForce = summarizeToolResult(toolName, out, req.Message)

			if autoForce {
				content := sanitizeAssistantOutput(autoSummary)
				_ = s.repo.CreateMessage(ctx, &domain.Message{
					ID:             uuid.NewString(),
					TenantID:       tenantID,
					ConversationID: convID,
					Role:           domain.RoleAssistant,
					Content:        content,
				})
				if emit != nil {
					_ = emit("message", map[string]any{"conversation_id": convID, "content": content})
					_ = emit("done", map[string]any{"conversation_id": convID})
				}
				return nil
			}

			messages = append(messages, DeepseekMessage{
				Role: "system",
				Content: "Instruções: responda diretamente à última mensagem do usuário usando o resultado da ferramenta executada. " +
					"Não faça introdução, não cumprimente e não descreva capacidades. Se não houver dados, explique isso e sugira próximos passos.",
			})
		}
	}

	for iteration := 0; iteration < s.maxIterations; iteration++ {
		assistant, usage, err := s.deepseek.Chat(ctx, messages, tools, s.maxTokens)
		if err != nil {
			if emit != nil {
				_ = emit("error", domain.ErrorEvent{Message: err.Error()})
			}
			return nil
		}

		if len(assistant.ToolCalls) == 0 {
			content := strings.TrimSpace(assistant.Content)
			if autoTriggered && (content == "" || looksLikeGenericAssistantReply(content)) {
				content = autoSummary
			}
			if isFirstTurn && looksLikeGenericAssistantReply(content) {
				content = nonGenericFirstTurnReply(req.ScreenContext, hasMCP)
			}
			content = sanitizeAssistantOutput(content)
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

		if requiresConfirmation(assistant.ToolCalls) {
			content := strings.TrimSpace(assistant.Content)
			content = ensureActionBlock(content, assistant.ToolCalls)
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
			Content:        strings.TrimSpace(assistant.Content),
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

				var args any
				if strings.TrimSpace(tc.Function.Arguments) != "" {
					var obj any
					if err := json.Unmarshal([]byte(tc.Function.Arguments), &obj); err == nil {
						args = obj
					} else {
						args = map[string]any{}
					}
				} else {
					args = map[string]any{}
				}

				out, hasError, _ := s.mcp.CallTool(ctx, session, tc.Function.Name, args)
				preview := strings.TrimSpace(out)
				if len(preview) > 200 {
					preview = preview[:200]
				}
				if emit != nil {
					_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: tc.ID, ResultPreview: preview, HasError: hasError})
				}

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

func screenLabelFromContext(screenContext any) string {
	m, ok := screenContext.(map[string]any)
	if !ok || m == nil {
		return ""
	}
	if v, ok := m["label"].(string); ok {
		return strings.TrimSpace(v)
	}
	return ""
}

func isConfirmationMessage(msg string) bool {
	m := strings.TrimSpace(msg)
	if m == "" {
		return false
	}
	m = strings.ToUpper(m)
	return strings.HasPrefix(m, "CONFIRMAR")
}

func toolIsReadOnly(toolName string) bool {
	n := strings.ToLower(strings.TrimSpace(toolName))
	return strings.HasPrefix(n, "get_") ||
		strings.HasPrefix(n, "list_") ||
		strings.HasPrefix(n, "search_") ||
		strings.HasPrefix(n, "find_") ||
		strings.HasPrefix(n, "fetch_")
}

func requiresConfirmation(calls []DeepseekToolCall) bool {
	for _, tc := range calls {
		if !toolIsReadOnly(tc.Function.Name) {
			return true
		}
	}
	return false
}

type suiteeAction struct {
	Title         string `json:"title"`
	Description   string `json:"description,omitempty"`
	PrimaryLabel  string `json:"primary_label,omitempty"`
	SecondaryLabel string `json:"secondary_label,omitempty"`
	ConfirmMessage string `json:"confirm_message,omitempty"`
}

func ensureActionBlock(content string, toolCalls []DeepseekToolCall) string {
	if strings.Contains(content, "```suitee_action") {
		return content
	}

	title := "Executar ação"
	if len(toolCalls) > 0 && strings.TrimSpace(toolCalls[0].Function.Name) != "" {
		title = strings.ReplaceAll(toolCalls[0].Function.Name, "_", " ")
		title = "Executar " + title
	}

	a := suiteeAction{
		Title:          title,
		Description:    "Posso executar esta ação no sistema. Confirme para continuar.",
		PrimaryLabel:   "Executar",
		SecondaryLabel: "Editar",
		ConfirmMessage: "CONFIRMAR",
	}
	b, _ := json.MarshalIndent(a, "", "  ")
	block := "```suitee_action\n" + string(b) + "\n```"

	if strings.TrimSpace(content) == "" {
		return block
	}
	return strings.TrimSpace(content) + "\n\n" + block
}

func (s *ChatService) tryExecutePendingToolCalls(
	ctx context.Context,
	session *MCPSession,
	tenantID string,
	accountID string,
	conversationID string,
	history []domain.Message,
	messages []DeepseekMessage,
	emit SSEEmitter,
) bool {
	pending := findPendingToolCalls(history)
	if len(pending) == 0 {
		return false
	}
	if !requiresConfirmation(pending) {
		return false
	}

	for _, tc := range pending {
		if emit != nil {
			_ = emit("tool_start", domain.ToolEvent{ToolName: tc.Function.Name, ToolCallID: tc.ID})
		}

		var args any
		if strings.TrimSpace(tc.Function.Arguments) != "" {
			var obj any
			if err := json.Unmarshal([]byte(tc.Function.Arguments), &obj); err == nil {
				args = obj
			} else {
				args = map[string]any{}
			}
		} else {
			args = map[string]any{}
		}

		out, hasError, _ := s.mcp.CallTool(ctx, session, tc.Function.Name, args)
		preview := strings.TrimSpace(out)
		if len(preview) > 200 {
			preview = preview[:200]
		}
		if emit != nil {
			_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: tc.ID, ResultPreview: preview, HasError: hasError})
		}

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
	}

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

func findPendingToolCalls(history []domain.Message) []DeepseekToolCall {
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

		if !requiresConfirmation(w.ToolCalls) {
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
			limit = 3
		}
		return "search_leads", map[string]any{"limit": limit}
	}
	if strings.Contains(m, "imóv") || strings.Contains(m, "imovel") || strings.Contains(m, "imóvel") || strings.Contains(m, "property") {
		limit := extractSmallInt(m)
		if limit == 0 {
			limit = 3
		}
		return "search_properties", map[string]any{"limit": limit}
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
		strings.Contains(x, "estou aqui para ajudar") ||
		strings.Contains(x, "sou a") && strings.Contains(x, "intelligence") ||
		strings.Contains(x, "posso fazer") ||
		strings.Contains(x, "o que você precisa") ||
		strings.Contains(x, "posso te ajudar") ||
		strings.Contains(x, "posso ajudar")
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
		lines := make([]string, 0, len(items)+2)
		lines = append(lines, "Aqui estão alguns leads encontrados:")
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			name, _ := m["name"].(string)
			status, _ := m["status"].(string)
			id, _ := m["id"].(string)
			line := "- " + strings.TrimSpace(name)
			if status != "" {
				line += " (" + status + ")"
			}
			if id != "" {
				line += " — " + id
			}
			lines = append(lines, line)
		}
		return strings.Join(lines, "\n"), false

	case "search_properties":
		total := intFromAny(meta["total"])
		if total == 0 {
			return "Não encontrei imóveis para esse filtro. Se quiser, posso buscar por tipo/status diferentes ou cadastrar um imóvel.", true
		}
		return "Encontrei imóveis. Quer que eu liste os 3 mais recentes ou filtre por status (available, sold, rented) e tipo (apartment, house, commercial)?", false

	case "get_calendar_events":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei compromissos na agenda para esse período/limite. Quer que eu busque com um limite maior?", true
		}
		return "Encontrei eventos na agenda. Quer que eu mostre os próximos 10 com data e título?", false

	case "get_deals_pipeline":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei deals no pipeline com esse filtro. Quer que eu busque sem filtro de status?", true
		}
		return "Encontrei deals no pipeline. Quer que eu liste os principais com estágio e valor?", false
	}

	_ = userMessage
	return "A ferramenta retornou dados. Quer que eu resuma os principais itens?", false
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
