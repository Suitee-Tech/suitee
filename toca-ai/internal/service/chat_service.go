package service

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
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

func (s *ChatService) emitPersistenceError(emit SSEEmitter, conversationID string) {
	if emit == nil {
		return
	}
	_ = emit("error", domain.ErrorEvent{Message: "Não consegui salvar o histórico desta conversa. Tente novamente."})
	if strings.TrimSpace(conversationID) != "" {
		_ = emit("done", map[string]any{"conversation_id": conversationID})
	}
}

func (s *ChatService) persistConversation(ctx context.Context, emit SSEEmitter, conv *domain.Conversation) error {
	if err := s.repo.CreateConversation(ctx, conv); err != nil {
		tenantID, _ := appCtx.GetTenantID(ctx)
		accountID, _ := appCtx.GetAccountID(ctx)
		logger.Error("Failed to persist conversation", map[string]interface{}{
			"error":           err.Error(),
			"conversation_id": conv.ID,
			"tenant_id":       tenantID,
			"account_id":      accountID,
		})
		return &SSEError{
			Message:        "Não consegui salvar o histórico desta conversa. Tente novamente.",
			Debug:          err.Error(),
			ConversationID: conv.ID,
		}
	}
	return nil
}

func (s *ChatService) persistMessage(ctx context.Context, emit SSEEmitter, conversationID string, msg *domain.Message) error {
	if err := s.repo.CreateMessage(ctx, msg); err != nil {
		tenantID, _ := appCtx.GetTenantID(ctx)
		accountID, _ := appCtx.GetAccountID(ctx)
		logger.Error("Failed to persist message", map[string]interface{}{
			"error":           err.Error(),
			"conversation_id": msg.ConversationID,
			"tenant_id":       tenantID,
			"account_id":      accountID,
		})
		return &SSEError{
			Message:        "Não consegui salvar o histórico desta conversa. Tente novamente.",
			Debug:          err.Error(),
			ConversationID: conversationID,
		}
	}
	return nil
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
		if err := s.persistConversation(ctx, emit, &domain.Conversation{
			ID:        convID,
			TenantID:  tenantID,
			AccountID: accountID,
			Title:     title,
			Metadata:  map[string]any{},
		}); err != nil {
			return err
		}
	}

	if req.Confirm == nil {
		userMsgID := uuid.NewString()
		if err := s.persistMessage(ctx, emit, convID, &domain.Message{
			ID:             userMsgID,
			TenantID:       tenantID,
			ConversationID: convID,
			Role:           domain.RoleUser,
			Content:        req.Message,
		}); err != nil {
			return err
		}
	}

	history, err := s.repo.ListMessages(ctx, convID, tenantID, accountID, 200)
	if err != nil {
		logger.Error(
			"Failed to list messages",
			"error", err.Error(),
			"tenant_id", tenantID,
			"account_id", accountID,
			"conversation_id", convID,
		)
		history = nil
	}
	history = trimHistory(history, 40)

	tools := []DeepseekTool{}
	hasMCP := false
	if session != nil {
		if t, err := s.mcp.ListTools(ctx, session); err == nil {
			tools = t
			hasMCP = true
		} else {
			logger.Error(
				"Failed to list MCP tools",
				"error", err.Error(),
				"tenant_id", tenantID,
				"account_id", accountID,
				"conversation_id", convID,
			)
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
	if req.ScreenContext != nil {
		entity, entityID := screenEntityFromContext(req.ScreenContext)
		if entityID == "" {
			_, p := screenFieldsFromContext(req.ScreenContext)
			entity, entityID = entityFromPath(p)
		}
		if entityID != "" {
			messages = append(messages, DeepseekMessage{
				Role: "system",
				Content: "Contexto de entidade:\n" +
					"- entity: " + entity + "\n" +
					"- entity_id: " + entityID + "\n" +
					"Instruções:\n" +
					"- Quando chamar ferramentas que aceitam lead_id/property_id/deal_id e o usuário não especificar, use entity_id como default.\n",
			})
		}
	}

	if isNewConversation {
		history, err = s.repo.ListMessages(ctx, convID, tenantID, accountID, 200)
		if err != nil {
			logger.Error(
				"Failed to list messages after conversation create",
				"error", err.Error(),
				"tenant_id", tenantID,
				"account_id", accountID,
				"conversation_id", convID,
			)
			history = nil
		}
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

	for iteration := 0; iteration < s.maxIterations; iteration++ {
		// Always sanitize before hitting DeepSeek — protects against orphan
		// tool_calls / tool messages from any source (trim boundaries, abandoned
		// confirmations, partial executions). Cheap O(n) scan.
		messages = sanitizeHistoryForDeepseek(messages)

		var streamed strings.Builder
		assistant, usage, err := s.deepseek.ChatStream(ctx, messages, tools, s.maxTokens, func(text string) {
			if strings.TrimSpace(text) == "" {
				return
			}
			streamed.WriteString(text)
			if emit == nil {
				return
			}
			_ = emit("message_delta", domain.MessageDeltaEvent{ConversationID: convID, Content: text})
		})
		if err != nil {
			logger.Error(
				"DeepSeek stream failed",
				"error", err.Error(),
				"tenant_id", tenantID,
				"account_id", accountID,
				"conversation_id", convID,
				"iteration", iteration,
			)
			return &SSEError{
				Message:        err.Error(),
				Debug:          err.Error(),
				ConversationID: convID,
			}
		}
		fullContent := assistant.Content
		if strings.TrimSpace(fullContent) == "" {
			fullContent = streamed.String()
		}

		if len(assistant.ToolCalls) == 0 {
			content := strings.TrimSpace(fullContent)
			lastToolName, lastToolOut := findLastToolInMessages(messages)
			if lastToolName != "" && lastToolOut != "" && shouldReuseLastToolResult(req.Message) {
				if interpreted, ok := s.llmInterpretToolResult(ctx, req.Message, lastToolName, lastToolOut); ok && strings.TrimSpace(interpreted) != "" {
					content = interpreted
				}
			}
			if hasMCP && session != nil && len(tools) > 0 && shouldAttemptAutoToolRouting(content) {
				recentTools := buildRecentToolContextFromMessages(messages, 3)
				if decision, ok := s.llmRouteTool(ctx, req.Message, req.ScreenContext, tools, recentTools); ok {
					if decision.Action == "ask_user" && strings.TrimSpace(decision.Question) != "" {
						content = strings.TrimSpace(decision.Question)
					} else if decision.Action == "call_tool" && strings.TrimSpace(decision.ToolName) != "" {
						if t, ok := toolIndex[decision.ToolName]; ok && t.ReadOnly {
							args := decision.Args
							if args == nil {
								args = map[string]any{}
							}
							args = enrichToolArgsForScreen(decision.ToolName, args, req.ScreenContext).(map[string]any)
							if emit != nil {
								_ = emit("tool_start", domain.ToolEvent{ToolName: decision.ToolName, ToolCallID: "auto:" + decision.ToolName})
							}
							start := time.Now()
							out, hasError, _ := s.mcp.CallTool(ctx, session, decision.ToolName, args)
							duration := time.Since(start)
							preview := strings.TrimSpace(out)
							if len(preview) > 200 {
								preview = preview[:200]
							}
							if emit != nil {
								_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: "auto:" + decision.ToolName, ResultPreview: preview, HasError: hasError})
							}
							s.recordToolInvocation(ctx, tenantID, accountID, convID, decision.ToolName, args, preview, !hasError, hasError, int(duration.Milliseconds()))
							if !hasError {
								if interpreted, ok := s.llmInterpretToolResult(ctx, req.Message, decision.ToolName, out); ok && strings.TrimSpace(interpreted) != "" {
									content = interpreted
								}
							}
						}
					}
				}
			}
			if hasMCP && session != nil && len(tools) > 0 && shouldForceReadToolFallback(content, req.Message) {
				if toolName, args := fallbackReadToolForUserMessage(req.Message, req.ScreenContext, toolIndex); toolName != "" {
					if t, ok := toolIndex[toolName]; ok && t.ReadOnly {
						args = enrichToolArgsForScreen(toolName, args, req.ScreenContext).(map[string]any)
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
						s.recordToolInvocation(ctx, tenantID, accountID, convID, toolName, args, preview, !hasError, hasError, int(duration.Milliseconds()))
						if !hasError {
							if interpreted, ok := s.llmInterpretToolResult(ctx, req.Message, toolName, out); ok && strings.TrimSpace(interpreted) != "" {
								content = interpreted
							} else if summary, ok := summarizeToolResult(toolName, out, req.Message); ok && strings.TrimSpace(summary) != "" {
								content = summary
							}
						}
					}
				}
			}
			if !strings.Contains(content, "```suitee_cards") && shouldAppendToolSummary(content) {
				lastToolName := ""
				lastToolOut := ""
				for i := len(messages) - 1; i >= 0; i-- {
					if messages[i].Role == "tool" && strings.TrimSpace(messages[i].Content) != "" {
						lastToolName = strings.TrimSpace(messages[i].Name)
						lastToolOut = messages[i].Content
						break
					}
				}
				if lastToolName != "" && lastToolOut != "" {
					if summary, ok := summarizeToolResult(lastToolName, lastToolOut, req.Message); ok && strings.TrimSpace(summary) != "" {
						content = strings.TrimSpace(content)
						if content == "" {
							content = summary
						} else {
							content = content + "\n\n" + summary
						}
					}
				}
			}
			content = sanitizeAssistantOutput(content)
			if err := s.persistMessage(ctx, emit, convID, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleAssistant,
				Content:        content,
				TokensIn:       usage.PromptTokens,
				TokensOut:      usage.CompletionTokens,
			}); err != nil {
				return err
			}
			if emit != nil {
				_ = emit("message", map[string]any{"conversation_id": convID, "content": content})
				_ = emit("done", map[string]any{"conversation_id": convID})
			}
			return nil
		}

		if requiresConfirmation(assistant.ToolCalls, toolIndex) {
			content := strings.TrimSpace(fullContent)
			content = appendSuiteeActionBlocksIfMissing(content, assistant.ToolCalls, toolIndex, req.ScreenContext)
			content = sanitizeAssistantOutput(content)

			toolCallsJSON := map[string]any{"tool_calls": assistant.ToolCalls}
			if err := s.persistMessage(ctx, emit, convID, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleAssistant,
				Content:        content,
				ToolCalls:      toolCallsJSON,
				TokensIn:       usage.PromptTokens,
				TokensOut:      usage.CompletionTokens,
			}); err != nil {
				return err
			}

			if emit != nil {
				_ = emit("message", map[string]any{"conversation_id": convID, "content": content})
				_ = emit("done", map[string]any{"conversation_id": convID})
			}
			return nil
		}

		toolCallsJSON := map[string]any{"tool_calls": assistant.ToolCalls}
		if err := s.persistMessage(ctx, emit, convID, &domain.Message{
			ID:             uuid.NewString(),
			TenantID:       tenantID,
			ConversationID: convID,
			Role:           domain.RoleAssistant,
			Content:        sanitizeAssistantOutput(strings.TrimSpace(fullContent)),
			ToolCalls:      toolCallsJSON,
			TokensIn:       usage.PromptTokens,
			TokensOut:      usage.CompletionTokens,
		}); err != nil {
			return err
		}

		messages = append(messages, DeepseekMessage{
			Role:      "assistant",
			Content:   fullContent,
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
			if err := s.persistMessage(ctx, emit, convID, &domain.Message{
				ID:             uuid.NewString(),
				TenantID:       tenantID,
				ConversationID: convID,
				Role:           domain.RoleTool,
				Content:        tr.content,
				ToolCallID:     tr.callID,
				ToolName:       tr.name,
			}); err != nil {
				return err
			}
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

// trimHistory keeps the tail of the conversation up to `max` messages while
// preserving tool-call atomicity. A naive `in[len(in)-max:]` can place the
// cut in the middle of an `assistant(tool_calls) → tool → tool` block, leaving
// either an orphan tool response at the start or an assistant with unmatched
// tool_calls — both produce DeepSeek 400 ("insufficient tool messages...").
//
// We never cut inside such a block: the start index is moved BACK to include
// the assistant message that preceded any tool messages at the boundary. If a
// pending assistant(tool_calls) is included but its tool responses were already
// trimmed away, it gets dropped by sanitizeHistoryForDeepseek before send.
func trimHistory(in []domain.Message, max int) []domain.Message {
	if max <= 0 {
		return in
	}
	if len(in) <= max {
		return in
	}
	start := len(in) - max
	// If the tentative start is a `tool` message, walk backward to include the
	// preceding assistant(tool_calls). Then keep walking back while the new
	// start is itself a tool message tail of an earlier assistant.
	for start > 0 && in[start].Role == domain.RoleTool {
		start--
	}
	// At this point start may sit on an assistant. If that assistant has
	// tool_calls and the tail of the slice still contains its tool responses,
	// we keep it; otherwise sanitizeHistoryForDeepseek will drop it later.
	return in[start:]
}

// sanitizeHistoryForDeepseek removes any structural inconsistency from the
// message list before it goes to the DeepSeek API. It enforces the OpenAI tool
// calling contract:
//
//   - every `tool` message must follow an assistant message in the same slice
//     whose tool_calls include the matching tool_call_id;
//   - every assistant message with `tool_calls` must be followed by a `tool`
//     message for EACH tool_call_id before any further assistant/user content.
//
// We drop messages that violate these rules instead of failing — better to send
// a slightly shorter context than to refuse the call. This protects against:
//   1. trimHistory boundaries that lost some tool responses;
//   2. abandoned conversations where the user closed the chat before confirming
//      a write tool, leaving an orphan assistant(tool_calls);
//   3. partial executions in tryExecutePendingToolCall that resolved only one
//      of multiple tool_calls.
func sanitizeHistoryForDeepseek(messages []DeepseekMessage) []DeepseekMessage {
	if len(messages) == 0 {
		return messages
	}

	out := make([]DeepseekMessage, 0, len(messages))

	// First pass: index assistant messages with tool_calls so we can decide
	// up-front whether each one has all of its tool responses present.
	for i := 0; i < len(messages); i++ {
		m := messages[i]

		if m.Role == "assistant" && len(m.ToolCalls) > 0 {
			// Collect required IDs.
			required := make(map[string]bool, len(m.ToolCalls))
			for _, tc := range m.ToolCalls {
				required[tc.ID] = true
			}
			// Walk forward until we hit another assistant/user/system message,
			// collecting tool responses by id.
			seen := make(map[string]bool, len(m.ToolCalls))
			j := i + 1
			for j < len(messages) {
				nxt := messages[j]
				if nxt.Role != "tool" {
					break
				}
				if nxt.ToolCallID != "" && required[nxt.ToolCallID] {
					seen[nxt.ToolCallID] = true
				}
				j++
			}
			complete := len(seen) == len(required)
			if !complete {
				// Drop this assistant entry AND any partial tool responses it
				// produced; jump i past them.
				missing := make([]string, 0, len(required)-len(seen))
				for id := range required {
					if !seen[id] {
						missing = append(missing, id)
					}
				}
				logger.Warn(
					"sanitizeHistoryForDeepseek: dropping orphan assistant tool_calls",
					"required_count", len(required),
					"seen_count", len(seen),
					"missing_ids", missing,
				)
				i = j - 1
				continue
			}
			// Keep the assistant + all matching tool responses; emit them now
			// and advance.
			out = append(out, m)
			for k := i + 1; k < j; k++ {
				if messages[k].Role == "tool" && required[messages[k].ToolCallID] {
					out = append(out, messages[k])
				}
			}
			i = j - 1
			continue
		}

		if m.Role == "tool" {
			// Orphan tool message (no preceding assistant with matching id, or
			// preceded one that we already emitted/dropped above). The matching
			// case is already handled inside the assistant branch via the inner
			// j-loop, so reaching here means orphan — skip it.
			continue
		}

		out = append(out, m)
	}
	return out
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

func screenFieldsFromContext(screenContext any) (string, string) {
	m, ok := screenContext.(map[string]any)
	if !ok || m == nil {
		return "", ""
	}
	label, _ := m["label"].(string)
	path, _ := m["path"].(string)
	return strings.TrimSpace(label), strings.TrimSpace(path)
}

func entityFromPath(path string) (string, string) {
	p := strings.TrimSpace(path)
	p = strings.TrimSuffix(p, "/")
	if p == "" {
		return "", ""
	}
	if m := regexp.MustCompile(`^/leads/([^/]+)$`).FindStringSubmatch(p); len(m) == 2 {
		return "lead", m[1]
	}
	if m := regexp.MustCompile(`^/(imoveis|properties)/([^/]+)$`).FindStringSubmatch(p); len(m) == 3 {
		return "property", m[2]
	}
	if m := regexp.MustCompile(`^/esteira/deals/([^/]+)$`).FindStringSubmatch(p); len(m) == 2 {
		return "deal", m[1]
	}
	return "", ""
}

func screenEntityFromContext(screenContext any) (string, string) {
	m, ok := screenContext.(map[string]any)
	if !ok || m == nil {
		return "", ""
	}
	entity, _ := m["entity"].(string)
	entityID, _ := m["entity_id"].(string)
	entity = strings.TrimSpace(entity)
	entityID = strings.TrimSpace(entityID)
	if entity != "" && entityID != "" {
		return entity, entityID
	}
	return entity, entityID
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
	entity, entityID := screenEntityFromContext(screenContext)
	if entity == "lead" && entityID != "" {
		return entityID
	}
	_, path := screenFieldsFromContext(screenContext)
	if entity, entityID = entityFromPath(path); entity == "lead" && entityID != "" {
		return entityID
	}
	return findFirstStringByKeys(screenContext, map[string]struct{}{
		"lead_id":        {},
		"leadId":         {},
		"selectedLeadId": {},
		"currentLeadId":  {},
	})
}

func screenPropertyIDFromContext(screenContext any) string {
	entity, entityID := screenEntityFromContext(screenContext)
	if entity == "property" && entityID != "" {
		return entityID
	}
	_, path := screenFieldsFromContext(screenContext)
	if entity, entityID = entityFromPath(path); entity == "property" && entityID != "" {
		return entityID
	}
	return findFirstStringByKeys(screenContext, map[string]struct{}{
		"property_id":        {},
		"propertyId":         {},
		"selectedPropertyId": {},
		"currentPropertyId":  {},
	})
}

func screenDealIDFromContext(screenContext any) string {
	entity, entityID := screenEntityFromContext(screenContext)
	if entity == "deal" && entityID != "" {
		return entityID
	}
	_, path := screenFieldsFromContext(screenContext)
	if entity, entityID = entityFromPath(path); entity == "deal" && entityID != "" {
		return entityID
	}
	return findFirstStringByKeys(screenContext, map[string]struct{}{
		"deal_id":        {},
		"dealId":         {},
		"selectedDealId": {},
		"currentDealId":  {},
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
	case "update_deal_status", "get_deal_by_id":
		if v, _ := m["deal_id"].(string); strings.TrimSpace(v) == "" {
			if id := screenDealIDFromContext(screenContext); id != "" {
				m["deal_id"] = id
			}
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

func shouldAttemptAutoToolRouting(assistantContent string) bool {
	c := strings.TrimSpace(assistantContent)
	if c == "" {
		return true
	}
	return isLikelyBoilerplate(c)
}

func shouldReuseLastToolResult(userMessage string) bool {
	u := strings.ToLower(strings.TrimSpace(userMessage))
	if u == "" {
		return false
	}
	if strings.Contains(u, "atualiz") ||
		strings.Contains(u, "recalcule") ||
		strings.Contains(u, "recalcular") ||
		strings.Contains(u, "de novo") ||
		strings.Contains(u, "novamente") ||
		strings.Contains(u, "recarreg") {
		return false
	}
	return true
}

func findLastToolInMessages(messages []DeepseekMessage) (string, string) {
	for i := len(messages) - 1; i >= 0; i-- {
		if messages[i].Role == "tool" && strings.TrimSpace(messages[i].Content) != "" {
			return strings.TrimSpace(messages[i].Name), messages[i].Content
		}
	}
	return "", ""
}

func buildRecentToolContextFromMessages(messages []DeepseekMessage, limit int) string {
	if limit <= 0 {
		limit = 3
	}
	type it struct {
		name    string
		preview string
	}
	items := make([]it, 0, limit)
	seen := map[string]struct{}{}
	for i := len(messages) - 1; i >= 0 && len(items) < limit; i-- {
		if messages[i].Role != "tool" {
			continue
		}
		name := strings.TrimSpace(messages[i].Name)
		if name == "" {
			continue
		}
		if _, ok := seen[name]; ok {
			continue
		}
		seen[name] = struct{}{}
		p := strings.TrimSpace(messages[i].Content)
		if len(p) > 240 {
			p = p[:240]
		}
		items = append(items, it{name: name, preview: p})
	}
	if len(items) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("Ferramentas já executadas nesta conversa (para evitar repetir chamadas):\n")
	for _, x := range items {
		b.WriteString("- ")
		b.WriteString(x.name)
		if x.preview != "" {
			b.WriteString(" (preview: ")
			b.WriteString(strings.ReplaceAll(x.preview, "\n", " "))
			b.WriteString(")")
		}
		b.WriteString("\n")
	}
	return strings.TrimSpace(b.String())
}

func shouldAppendToolSummary(content string) bool {
	c := strings.TrimSpace(content)
	if c == "" {
		return true
	}
	low := strings.ToLower(c)
	if strings.Contains(low, "o que você gostaria de fazer") ||
		strings.Contains(low, "como posso ajudar") ||
		strings.Contains(low, "aqui estão algumas ações") ||
		strings.Contains(low, "posso ajudar com") {
		return true
	}
	if strings.HasSuffix(c, "?") && len([]rune(c)) < 90 {
		return true
	}
	return false
}

type toolRouterDecision struct {
	Action   string         `json:"action"`
	ToolName string         `json:"tool_name"`
	Args     map[string]any `json:"args"`
	Question string         `json:"question"`
}

func (s *ChatService) llmRouteTool(ctx context.Context, userMessage string, screenContext any, tools []DeepseekTool, recentToolsContext string) (toolRouterDecision, bool) {
	label, path := screenFieldsFromContext(screenContext)
	var ctxJSON string
	if screenContext != nil {
		if b, err := json.Marshal(screenContext); err == nil {
			ctxJSON = string(b)
		}
	}

	var b strings.Builder
	b.WriteString("Você é um roteador de ferramentas para a Suitee Intelligence.\n")
	b.WriteString("Tarefa: decidir se deve chamar uma ferramenta read-only do MCP ou perguntar algo ao usuário.\n")
	b.WriteString("Responda SOMENTE com JSON válido (sem Markdown, sem texto extra).\n")
	b.WriteString("Schema:\n")
	b.WriteString("{\"action\":\"call_tool|ask_user|no_tool\",\"tool_name\":\"\",\"args\":{},\"question\":\"\"}\n")
	b.WriteString("Regras:\n")
	b.WriteString("- Se precisar de dados atuais para responder, use action=call_tool.\n")
	b.WriteString("- Só escolha ferramentas read-only (get_*, list_*, search_*, find_*, fetch_*).\n")
	b.WriteString("- Se faltar contexto crítico, use action=ask_user com 1-2 perguntas objetivas.\n")
	b.WriteString("- Se der para responder sem dados atuais, use action=no_tool.\n\n")
	b.WriteString("Contexto de tela:\n")
	b.WriteString("- label: " + strings.TrimSpace(label) + "\n")
	b.WriteString("- path: " + strings.TrimSpace(path) + "\n")
	if ctxJSON != "" {
		b.WriteString("- screen_context_json: " + ctxJSON + "\n")
	}
	if strings.TrimSpace(recentToolsContext) != "" {
		b.WriteString("\n")
		b.WriteString(strings.TrimSpace(recentToolsContext))
		b.WriteString("\n")
	}
	b.WriteString("\nFerramentas disponíveis:\n")
	for _, t := range tools {
		name := strings.TrimSpace(t.Function.Name)
		desc := strings.TrimSpace(t.Function.Description)
		if name == "" || desc == "" {
			continue
		}
		b.WriteString("- " + name + ": " + desc + "\n")
	}

	msgs := []DeepseekMessage{
		{Role: "system", Content: b.String()},
		{Role: "user", Content: strings.TrimSpace(userMessage)},
	}
	assistant, _, err := s.deepseek.ChatNoTools(ctx, msgs, 512)
	if err != nil {
		return toolRouterDecision{}, false
	}

	raw := strings.TrimSpace(assistant.Content)
	var out toolRouterDecision
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return toolRouterDecision{}, false
	}
	out.Action = strings.TrimSpace(out.Action)
	out.ToolName = strings.TrimSpace(out.ToolName)
	out.Question = strings.TrimSpace(out.Question)
	if out.Action == "" {
		return toolRouterDecision{}, false
	}
	return out, true
}

func (s *ChatService) llmInterpretToolResult(ctx context.Context, userMessage string, toolName string, toolOutput string) (string, bool) {
	listWanted := userExplicitlyRequestsList(userMessage)

	sys := "Você é a Suitee Intelligence.\n" +
		"Você recebeu dados do sistema (MCP) em JSON.\n" +
		"Use somente esses dados para responder. Não invente números.\n" +
		"Responda em pt-BR e use Markdown estruturado.\n" +
		"Faça análise/síntese (resumo, evidências, insights, próximos passos).\n" +
		"Não escreva menu de opções genérico.\n"
	if listWanted {
		sys += "O usuário pediu explicitamente uma listagem. Você pode usar no máximo 1 bloco ```suitee_cards``` para listar entidades navegáveis com open_path.\n"
	} else {
		sys += "O usuário NÃO pediu listagem explícita. Não use ```suitee_cards```. Prefira resumo e agregações em Markdown.\n"
	}

	msgs := []DeepseekMessage{
		{Role: "system", Content: sys},
		{Role: "user", Content: strings.TrimSpace(userMessage)},
		{Role: "system", Content: "Tool result (" + strings.TrimSpace(toolName) + "):\n" + toolOutput},
	}
	assistant, _, err := s.deepseek.ChatNoTools(ctx, msgs, s.maxTokens)
	if err != nil {
		return "", false
	}
	return strings.TrimSpace(assistant.Content), true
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

func shouldForceReadToolFallback(assistantContent string, userMessage string) bool {
	u := strings.ToLower(strings.TrimSpace(userMessage))
	if u == "" {
		return false
	}
	wantsData := strings.HasPrefix(u, "/") ||
		strings.Contains(u, "listar") ||
		strings.Contains(u, "liste") ||
		strings.Contains(u, "mostre") ||
		strings.Contains(u, "exiba") ||
		strings.Contains(u, "quais ") ||
		strings.Contains(u, "me traga") ||
		strings.Contains(u, "recent") ||
		strings.Contains(u, "últim") ||
		strings.Contains(u, "ultim") ||
		strings.Contains(u, "taxa") ||
		strings.Contains(u, "convers") ||
		strings.Contains(u, "funil") ||
		strings.Contains(u, "propor") ||
		strings.Contains(u, "percent") ||
		strings.Contains(u, "porcent") ||
		strings.Contains(u, "distrib") ||
		strings.Contains(u, "quebra") ||
		strings.Contains(u, "kpi") ||
		strings.Contains(u, "métrica") ||
		strings.Contains(u, "metrica") ||
		strings.Contains(u, "performance") ||
		strings.Contains(u, "fechad") ||
		strings.Contains(u, "ganh")
	if !wantsData {
		return false
	}
	a := strings.ToLower(strings.TrimSpace(assistantContent))
	if a == "" {
		return true
	}
	if strings.Contains(a, "o que você gostaria de fazer") ||
		strings.Contains(a, "qual dessas opções") ||
		strings.Contains(a, "como posso ajudar") ||
		strings.Contains(a, "posso:") ||
		strings.Contains(a, "posso ") {
		return true
	}
	if strings.HasSuffix(a, "?") && len([]rune(a)) < 80 {
		return true
	}
	return false
}

func fallbackReadToolForUserMessage(userMessage string, screenContext any, toolIndex map[string]DeepseekTool) (string, map[string]any) {
	msg := strings.ToLower(strings.TrimSpace(userMessage))
	if msg == "" {
		return "", nil
	}
	label, path := screenFieldsFromContext(screenContext)
	label = strings.ToLower(label)

	entity, entityID := screenEntityFromContext(screenContext)
	if entityID == "" {
		entity, entityID = entityFromPath(path)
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

	wantsDetail := strings.Contains(msg, "detalh") || strings.Contains(msg, "resum") || strings.Contains(msg, "este ") || strings.Contains(msg, "essa ")
	wantsAnalytics := strings.Contains(msg, "taxa") ||
		strings.Contains(msg, "convers") ||
		strings.Contains(msg, "funil") ||
		strings.Contains(msg, "propor") ||
		strings.Contains(msg, "percent") ||
		strings.Contains(msg, "porcent") ||
		strings.Contains(msg, "distrib") ||
		strings.Contains(msg, "quebra") ||
		strings.Contains(msg, "kpi") ||
		strings.Contains(msg, "métrica") ||
		strings.Contains(msg, "metrica") ||
		strings.Contains(msg, "performance") ||
		strings.Contains(msg, "fechad") ||
		strings.Contains(msg, "ganh")

	switch entity {
	case "lead":
		if wantsDetail {
			if _, ok := toolIndex["get_lead_by_id"]; ok && entityID != "" {
				return "get_lead_by_id", map[string]any{"lead_id": entityID}
			}
		}
	case "property":
		if wantsDetail {
			if _, ok := toolIndex["get_property_by_id"]; ok && entityID != "" {
				return "get_property_by_id", map[string]any{"property_id": entityID}
			}
		}
	case "deal":
		if wantsDetail || strings.Contains(msg, "checklist") || strings.Contains(msg, "document") {
			if _, ok := toolIndex["get_deal_by_id"]; ok && entityID != "" {
				return "get_deal_by_id", map[string]any{"deal_id": entityID}
			}
		}
	}

	switch {
	case wantsAnalytics:
		if (strings.Contains(msg, "lead") || strings.Contains(label, "lead")) && !strings.Contains(msg, "deal") && !strings.Contains(msg, "negóci") && !strings.Contains(msg, "negocia") {
			if _, ok := toolIndex["search_leads"]; ok {
				if limit < 50 {
					limit = 200
				}
				return "search_leads", map[string]any{"limit": limit}
			}
		}
		if _, ok := toolIndex["get_deals_pipeline"]; ok {
			return "get_deals_pipeline", map[string]any{}
		}
	case strings.Contains(msg, "lead") || strings.Contains(label, "lead"):
		if _, ok := toolIndex["search_leads"]; ok {
			return "search_leads", map[string]any{"limit": limit}
		}
	case strings.Contains(msg, "imóve") || strings.Contains(msg, "imove") || strings.Contains(msg, "propriedad") || strings.Contains(label, "imóve") || strings.Contains(label, "imove"):
		if _, ok := toolIndex["search_properties"]; ok {
			return "search_properties", map[string]any{"limit": limit}
		}
	case strings.Contains(msg, "agenda") || strings.Contains(msg, "compromiss") || strings.Contains(msg, "calend"):
		if _, ok := toolIndex["get_calendar_events"]; ok {
			return "get_calendar_events", map[string]any{"limit": limit}
		}
	case strings.Contains(msg, "pipeline") || strings.Contains(msg, "deal") || strings.Contains(msg, "negocia") || strings.Contains(msg, "negóci") || strings.Contains(msg, "esteira"):
		if _, ok := toolIndex["get_deals_pipeline"]; ok {
			return "get_deals_pipeline", map[string]any{}
		}
	}
	return "", nil
}

type suiteeAction struct {
	ActionID       string `json:"action_id"`
	ToolName       string `json:"tool_name"`
	Title          string `json:"title"`
	Description    string `json:"description,omitempty"`
	ConfirmMessage string `json:"confirm_message,omitempty"`
	Prefill        string `json:"prefill,omitempty"`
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
			ConfirmMessage: "CONFIRMAR " + tc.Function.Name,
			Prefill:        "CONFIRMAR " + tc.Function.Name,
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

	if err := s.persistMessage(ctx, emit, conversationID, &domain.Message{
		ID:             uuid.NewString(),
		TenantID:       tenantID,
		ConversationID: conversationID,
		Role:           domain.RoleTool,
		Content:        out,
		ToolCallID:     tc.ID,
		ToolName:       tc.Function.Name,
	}); err != nil {
		return true
	}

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

	messages = sanitizeHistoryForDeepseek(messages)
	assistant, usage, err := s.deepseek.ChatNoTools(ctx, messages, s.maxTokens)
	if err != nil {
		if emit != nil {
			_ = emit("error", domain.ErrorEvent{Message: err.Error()})
		}
		return true
	}

	content := sanitizeAssistantOutput(strings.TrimSpace(assistant.Content))
	if err := s.persistMessage(ctx, emit, conversationID, &domain.Message{
		ID:             uuid.NewString(),
		TenantID:       tenantID,
		ConversationID: conversationID,
		Role:           domain.RoleAssistant,
		Content:        content,
		TokensIn:       usage.PromptTokens,
		TokensOut:      usage.CompletionTokens,
	}); err != nil {
		return true
	}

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
	if err := s.toolInvRepo.Create(ctx, &domain.ToolInvocation{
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
	}); err != nil {
		logger.Error(
			"Failed to persist tool invocation",
			"error", err.Error(),
			"tenant_id", tenantID,
			"account_id", accountID,
			"conversation_id", conversationID,
			"tool_name", toolName,
		)
	}
}

func sanitizeAssistantOutput(s string) string {
	orig := strings.TrimSpace(s)
	if orig == "" {
		return ""
	}
	stripped := strings.TrimSpace(stripAssistantBoilerplate(orig))
	if stripped == "" {
		if isLikelyBoilerplate(orig) {
			return "Para eu avançar com isso, preciso alinhar 2 pontos:\n\n" +
				"- Qual período devo considerar? (ex.: últimos 30 dias)\n" +
				"- O que conta como “fechado” aqui: **Convertido**, **Contrato**, ou outro status?\n\n" +
				"Se você preferir, eu posso assumir **últimos 30 dias** e começar agora."
		}
		stripped = orig
	}
	s = stripped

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
	out := strings.TrimSpace(b.String())
	if out == "" {
		return strings.TrimSpace(orig)
	}
	return out
}

func isLikelyBoilerplate(s string) bool {
	low := strings.ToLower(strings.TrimSpace(s))
	return strings.Contains(low, "como posso ajudar") ||
		strings.Contains(low, "o que você gostaria de fazer") ||
		strings.Contains(low, "o que você gostaria de consultar") ||
		strings.Contains(low, "o que você gostaria de analisar") ||
		strings.Contains(low, "o que você gostaria de consultar ou analisar") ||
		strings.Contains(low, "o que você precisa") ||
		strings.Contains(low, "aqui estão algumas") ||
		strings.Contains(low, "ações possíveis") ||
		strings.Contains(low, "você está na tela") ||
		strings.Contains(low, "posso ajudar com")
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

		if strings.Contains(low, "como posso ajudar") ||
			strings.Contains(low, "o que você gostaria de fazer") ||
			strings.Contains(low, "o que você gostaria de consultar") ||
			strings.Contains(low, "o que você gostaria de analisar") ||
			strings.Contains(low, "o que você gostaria de consultar ou analisar") ||
			strings.Contains(low, "o que você precisa") ||
			strings.Contains(low, "aqui estão algumas coisas que posso fazer") {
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
	listWanted := userExplicitlyRequestsList(userMessage)

	switch toolName {
	case "create_deal_from_lead_and_property":
		dealID := firstString(obj, "deal_id")
		if dealID == "" {
			return "A ação foi executada, mas não consegui identificar o deal criado.", true
		}
		if !listWanted {
			out := "### Deal criado\n\n" +
				"- ID: " + dealID + "\n" +
				"- Próximo passo sugerido: revisar checklist e avançar para proposta.\n\n" +
				"Quer que eu abra o deal ou inicie o checklist?"
			return out, true
		}
		opsCount := 0
		if ops, ok := obj["ops"].([]any); ok {
			opsCount = len(ops)
		}
		block := suiteeCardsBlock{
			Title: "Deal",
			Items: []suiteeCardItem{
				{
					Key:         dealID,
					Title:       "Deal criado",
					Subtitle:    "ID " + dealID,
					Badges:      []string{fmt.Sprintf("%d operações", opsCount)},
					StatusColor: "green",
					OpenPath:    "/esteira/deals/" + dealID,
					Copy:        dealID,
					ActionPrompt: "Sugira os próximos passos imediatos para este deal (checklist, proposta e pendências).",
				},
			},
		}
		return mustSuiteeCards(block), true

	case "search_leads":
		total := intFromAny(meta["total"])
		if total == 0 {
			return "Não encontrei leads para esse filtro. Se quiser, posso listar por outro status (ex.: novo, contato, agendado) ou criar um lead agora.", true
		}
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Encontrei leads, mas não consegui listar os itens retornados. Quer que eu tente novamente com outro limite?", true
		}
		if !listWanted {
			return formatLeadsMarkdown(items, total), true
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
			email := firstString(m, "email")
			createdAt := firstString(m, "created_at", "createdAt")

			sub := strings.TrimSpace(assignee)
			if sub == "" && phone != "" {
				sub = phone
			}
			badges := make([]string, 0, 3)
			if status != "" {
				badges = append(badges, humanizeLeadStatus(status))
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

			metadata := make([]suiteeCardMetadata, 0, 2)
			if phone != "" {
				metadata = append(metadata, suiteeCardMetadata{Kind: "phone", Value: phone})
			}
			if createdAt != "" {
				metadata = append(metadata, suiteeCardMetadata{Kind: "date", Value: createdAt})
			}
			details := make([]suiteeCardDetail, 0, 4)
			if email != "" {
				details = append(details, suiteeCardDetail{Label: "Email", Value: email})
			}
			if assignee != "" {
				details = append(details, suiteeCardDetail{Label: "Responsável", Value: assignee})
			}

			block.Items = append(block.Items, suiteeCardItem{
				Key:         id,
				Title:       strings.TrimSpace(name),
				Subtitle:    sub,
				Badges:      badges,
				StatusColor: statusColorFromStatus(status),
				OpenPath:    openPath,
				Copy:        copyText,
				ActionPrompt: actionPrompt,
				Metadata:    metadata,
				Details:     details,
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
		if !listWanted {
			return formatPropertiesMarkdown(items, total), true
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
			if price == "" {
				if v := nestedNumber(m, "pricing", "sale_price", "current_amount"); v > 0 {
					price = fmt.Sprintf("%.0f", v)
				} else if v := nestedNumber(m, "pricing", "rent_price", "current_amount"); v > 0 {
					price = fmt.Sprintf("%.0f", v)
				}
			}
			priceFmt := formatCurrencyBRL(price)
			neighborhood := nestedString(m, "address", "neighborhood")
			city := nestedString(m, "address", "city")
			bedrooms := nestedNumber(m, "features", "bedrooms")
			bathrooms := nestedNumber(m, "features", "bathrooms")
			area := nestedNumber(m, "areas", "total")

			badges := make([]string, 0, 3)
			if pType != "" {
				badges = append(badges, humanizePropertyType(pType))
			}
			if status != "" {
				badges = append(badges, humanizePropertyStatus(status))
			}
			sub := strings.TrimSpace(priceFmt)

			openPath := ""
			if id != "" {
				openPath = "/imoveis/" + id
			}
			copyText := strings.TrimSpace(title)
			actionPrompt := "Resuma os pontos fortes do imóvel \"" + strings.TrimSpace(title) + "\" e sugira o melhor próximo passo comercial."

			metadata := make([]suiteeCardMetadata, 0, 2)
			if priceFmt != "" {
				metadata = append(metadata, suiteeCardMetadata{Kind: "currency", Value: priceFmt})
			}
			details := make([]suiteeCardDetail, 0, 6)
			loc := strings.TrimSpace(strings.Trim(strings.Join([]string{neighborhood, city}, " · "), " ·"))
			if loc != "" {
				details = append(details, suiteeCardDetail{Label: "Local", Value: loc})
			}
			if bedrooms > 0 {
				details = append(details, suiteeCardDetail{Label: "Quartos", Value: fmt.Sprintf("%d", int(bedrooms))})
			}
			if bathrooms > 0 {
				details = append(details, suiteeCardDetail{Label: "Banheiros", Value: fmt.Sprintf("%d", int(bathrooms))})
			}
			if area > 0 {
				details = append(details, suiteeCardDetail{Label: "Área", Value: fmt.Sprintf("%.0f m²", area)})
			}

			block.Items = append(block.Items, suiteeCardItem{
				Key:         id,
				Title:       strings.TrimSpace(title),
				Subtitle:    sub,
				Badges:      badges,
				StatusColor: statusColorFromStatus(status),
				OpenPath:    openPath,
				Copy:        copyText,
				ActionPrompt: actionPrompt,
				Metadata:    metadata,
				Details:     details,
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
		return formatAgendaMarkdown(items), true

	case "get_deals_pipeline":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei deals no pipeline com esse filtro. Quer que eu busque sem filtro de status?", true
		}
		if !listWanted {
			return formatPipelineMarkdown(items), true
		}
		if isPipelineAggregate(items) {
			return formatPipelineMarkdown(items), true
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
			valueFmt := formatCurrencyBRL(value)

			badges := make([]string, 0, 2)
			if stage != "" {
				badges = append(badges, humanizeDealStage(stage))
			}
			sub := strings.TrimSpace(valueFmt)

			openPath := "/esteira"
			if id != "" {
				openPath = "/esteira/deals/" + id
			}
			copyText := strings.TrimSpace(title)
			if stage != "" {
				copyText += " — " + humanizeDealStage(stage)
			}
			if valueFmt != "" {
				copyText += " — " + valueFmt
			}
			actionPrompt := "Sugira a próxima ação mais provável para avançar este deal: \"" + strings.TrimSpace(title) + "\"."

			block.Items = append(block.Items, suiteeCardItem{
				Key:         id,
				Title:       strings.TrimSpace(title),
				Subtitle:    sub,
				Badges:      badges,
				StatusColor: statusColorFromStatus(stage),
				OpenPath:    openPath,
				Copy:        copyText,
				ActionPrompt: actionPrompt,
				Metadata: func() []suiteeCardMetadata {
					if valueFmt == "" {
						return nil
					}
					return []suiteeCardMetadata{{Kind: "currency", Value: valueFmt}}
				}(),
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei deals no pipeline, mas não consegui montar a lista. Quer que eu tente novamente com outro filtro?", true
		}
		return mustSuiteeCards(block), true

	case "get_deal_by_id", "update_deal_status", "init_deal_checklist", "add_deal_checklist_item", "update_deal_checklist_item_status", "solicit_deal_checklist_item", "remove_deal_checklist_item":
		dm, ok := data.(map[string]any)
		if !ok || dm == nil {
			return "Encontrei dados do deal, mas não consegui montar a visualização. Tente novamente.", true
		}
		if !listWanted {
			return formatDealMarkdown(dm), true
		}
		return mustSuiteeCards(buildDealCards(dm)), true
	}

	_ = userMessage
	return "A ferramenta retornou dados. Quer que eu resuma os principais itens?", false
}

func userExplicitlyRequestsList(userMessage string) bool {
	u := strings.ToLower(strings.TrimSpace(userMessage))
	if u == "" {
		return false
	}
	if strings.HasPrefix(u, "/leads") || strings.HasPrefix(u, "/imoveis") || strings.HasPrefix(u, "/imóveis") || strings.HasPrefix(u, "/pipeline") {
		return true
	}
	return strings.Contains(u, "liste") ||
		strings.Contains(u, "listar") ||
		strings.Contains(u, "mostre") ||
		strings.Contains(u, "mostra") ||
		strings.Contains(u, "exiba") ||
		strings.Contains(u, "exibir") ||
		strings.Contains(u, "me traga") ||
		strings.Contains(u, "me mostre") ||
		strings.Contains(u, "lista ") ||
		strings.Contains(u, "quais ")
}

func formatLeadsMarkdown(items []any, total int) string {
	statusCounts := map[string]int{}
	sample := make([]string, 0, 5)
	for i, it := range items {
		m, _ := it.(map[string]any)
		if m == nil {
			continue
		}
		status := humanizeLeadStatus(firstString(m, "status", "stage"))
		if status != "" {
			statusCounts[status]++
		}
		if i < 5 {
			name := strings.TrimSpace(firstString(m, "name", "full_name", "title"))
			assignee := strings.TrimSpace(firstString(m, "assignee_name", "broker_name", "owner_name"))
			line := "- " + name
			if status != "" {
				line += " · " + status
			}
			if assignee != "" {
				line += " · " + assignee
			}
			sample = append(sample, line)
		}
	}
	var b strings.Builder
	b.WriteString("### Leads\n\n")
	if total > 0 {
		b.WriteString("- Total encontrado: " + fmt.Sprintf("%d", total) + "\n")
	}
	if len(statusCounts) > 0 {
		b.WriteString("- Amostra por status: ")
		i := 0
		for st, c := range statusCounts {
			if i > 0 {
				b.WriteString(", ")
			}
			b.WriteString(st + " (" + fmt.Sprintf("%d", c) + ")")
			i++
			if i >= 4 {
				break
			}
		}
		b.WriteString("\n")
	}
	if len(sample) > 0 {
		b.WriteString("\n**Amostra (até 5):**\n")
		b.WriteString(strings.Join(sample, "\n"))
	}
	b.WriteString("\n\nSe quiser, eu posso **listar** os leads em cards com ações (Abrir/Copiar/Próximos passos).")
	return strings.TrimSpace(b.String())
}

func formatPropertiesMarkdown(items []any, total int) string {
	typeCounts := map[string]int{}
	statusCounts := map[string]int{}
	sample := make([]string, 0, 5)
	for i, it := range items {
		m, _ := it.(map[string]any)
		if m == nil {
			continue
		}
		pt := humanizePropertyType(firstString(m, "type", "property_type"))
		st := humanizePropertyStatus(firstString(m, "status"))
		if pt != "" {
			typeCounts[pt]++
		}
		if st != "" {
			statusCounts[st]++
		}
		if i < 5 {
			title := strings.TrimSpace(firstString(m, "title", "name", "reference", "code"))
			price := formatCurrencyBRL(firstString(m, "price", "value"))
			line := "- " + title
			if price != "" {
				line += " · " + price
			}
			if st != "" {
				line += " · " + st
			}
			sample = append(sample, line)
		}
	}
	var b strings.Builder
	b.WriteString("### Imóveis\n\n")
	if total > 0 {
		b.WriteString("- Total encontrado: " + fmt.Sprintf("%d", total) + "\n")
	}
	if len(typeCounts) > 0 {
		b.WriteString("- Tipos (amostra): ")
		i := 0
		for t, c := range typeCounts {
			if i > 0 {
				b.WriteString(", ")
			}
			b.WriteString(t + " (" + fmt.Sprintf("%d", c) + ")")
			i++
			if i >= 4 {
				break
			}
		}
		b.WriteString("\n")
	}
	if len(statusCounts) > 0 {
		b.WriteString("- Status (amostra): ")
		i := 0
		for st, c := range statusCounts {
			if i > 0 {
				b.WriteString(", ")
			}
			b.WriteString(st + " (" + fmt.Sprintf("%d", c) + ")")
			i++
			if i >= 4 {
				break
			}
		}
		b.WriteString("\n")
	}
	if len(sample) > 0 {
		b.WriteString("\n**Amostra (até 5):**\n")
		b.WriteString(strings.Join(sample, "\n"))
	}
	b.WriteString("\n\nSe quiser, eu posso **listar** os imóveis em cards com ações (Abrir/Copiar/Próximos passos).")
	return strings.TrimSpace(b.String())
}

func formatDealMarkdown(deal map[string]any) string {
	dealID := strings.TrimSpace(firstString(deal, "display_id", "displayId"))
	if dealID == "" {
		dealID = strings.TrimSpace(firstString(deal, "id"))
	}
	status := humanizeDealStage(firstString(deal, "status", "stage"))
	dealType := humanizeDealType(firstString(deal, "type"))
	value := nestedNumber(deal, "value")
	customer := strings.TrimSpace(firstString(deal, "customer_name", "customerName"))
	updatedAt := strings.TrimSpace(firstString(deal, "updated_at"))

	var b strings.Builder
	b.WriteString("### Deal\n\n")
	if dealID != "" {
		b.WriteString("- Identificador: " + dealID + "\n")
	}
	if dealType != "" {
		b.WriteString("- Tipo: " + dealType + "\n")
	}
	if status != "" {
		b.WriteString("- Etapa/status: " + status + "\n")
	}
	if value > 0 {
		b.WriteString("- Valor: " + formatCurrencyBRLFromFloat(value) + "\n")
	}
	if customer != "" {
		b.WriteString("- Cliente: " + customer + "\n")
	}
	if updatedAt != "" {
		b.WriteString("- Atualizado em: " + updatedAt + "\n")
	}
	b.WriteString("\nQuer que eu resuma as pendências do checklist e sugira o próximo passo para avançar este deal?")
	return strings.TrimSpace(b.String())
}

func isPipelineAggregate(items []any) bool {
	for _, it := range items {
		m, ok := it.(map[string]any)
		if !ok || m == nil {
			continue
		}
		if strings.TrimSpace(firstString(m, "id")) != "" {
			return false
		}
		if strings.TrimSpace(firstString(m, "stage", "status")) != "" {
			return true
		}
	}
	return false
}

func formatPipelineMarkdown(items []any) string {
	type row struct {
		stage string
		count int
		value string
		isClosed bool
	}
	rows := make([]row, 0, len(items))
	totalCount := 0
	closedCount := 0
	var totalValue float64
	for _, it := range items {
		m, ok := it.(map[string]any)
		if !ok || m == nil {
			continue
		}
		stage := strings.TrimSpace(firstString(m, "stage", "status"))
		if stage == "" {
			continue
		}
		stageHuman := humanizeDealStage(stage)
		stageLow := strings.ToLower(stageHuman)
		isClosed := strings.Contains(stageLow, "convert") || strings.Contains(stageLow, "fech") || strings.Contains(stageLow, "ganh") || strings.Contains(stageLow, "contrat")
		count := intFromAny(m["count"])
		if count <= 0 {
			count = intFromAny(m["total"])
		}
		if count <= 0 {
			count = intFromAny(m["qty"])
		}
		if count <= 0 {
			if v := nestedNumber(m, "count"); v > 0 {
				count = int(v)
			}
		}
		valStr := strings.TrimSpace(firstString(m, "value", "amount", "total_value"))
		valNum := nestedNumber(m, "value")
		if valNum <= 0 && valStr != "" {
			valStrFmt := formatCurrencyBRL(valStr)
			valStr = valStrFmt
		}
		if valNum > 0 {
			totalValue += valNum
			valStr = formatCurrencyBRLFromFloat(valNum)
		}
		if count > 0 {
			totalCount += count
			if isClosed {
				closedCount += count
			}
		}
		rows = append(rows, row{
			stage: stageHuman,
			count: count,
			value: valStr,
			isClosed: isClosed,
		})
	}
	if len(rows) == 0 {
		return "Não consegui resumir o pipeline a partir da resposta da ferramenta."
	}
	var b strings.Builder
	b.WriteString("### Pipeline\n")
	if totalCount > 0 || totalValue > 0 {
		b.WriteString("\n")
		b.WriteString("- Total: ")
		if totalCount > 0 {
			b.WriteString(fmt.Sprintf("%d deals", totalCount))
		} else {
			b.WriteString("—")
		}
		if totalValue > 0 {
			b.WriteString(" · ")
			b.WriteString(formatCurrencyBRLFromFloat(totalValue))
		}
		if totalCount > 0 && closedCount > 0 {
			b.WriteString(" · ")
			b.WriteString("Fechados: ")
			b.WriteString(fmt.Sprintf("%d", closedCount))
			b.WriteString(" (")
			b.WriteString(fmt.Sprintf("%.1f", (float64(closedCount)/float64(totalCount))*100))
			b.WriteString("%)")
		}
		b.WriteString("\n")
	}
	b.WriteString("\n| Etapa | Qtde | Valor |\n|---|---:|---:|\n")
	for _, r := range rows {
		b.WriteString("| ")
		b.WriteString(r.stage)
		b.WriteString(" | ")
		if r.count > 0 {
			b.WriteString(fmt.Sprintf("%d", r.count))
		} else {
			b.WriteString("—")
		}
		b.WriteString(" | ")
		if r.value != "" {
			b.WriteString(r.value)
		} else {
			b.WriteString("—")
		}
		b.WriteString(" |\n")
	}
	b.WriteString("\n### Insights\n")
	if totalCount > 0 && closedCount == 0 {
		b.WriteString("\n- Não identifiquei nenhuma etapa claramente “fechada/convertida” nos dados retornados. Me diga qual etapa conta como fechamento para eu calcular corretamente.\n")
	} else if totalCount > 0 {
		b.WriteString("\n- Conversão aproximada para etapas finais (fechado/convertido/contrato): ")
		b.WriteString(fmt.Sprintf("%.1f", (float64(closedCount)/float64(totalCount))*100))
		b.WriteString("%.\n")
	}
	b.WriteString("\n### Próximos passos\n")
	b.WriteString("\n- Se você me disser o período (ex.: últimos 30 dias) e qual etapa é “fechamento”, eu recalculo e detalho gargalos por etapa.\n")
	return strings.TrimSpace(b.String())
}

func formatAgendaMarkdown(items []any) string {
	var b strings.Builder
	b.WriteString("### Agenda\n\n")
	limit := minInt(len(items), 10)
	for i := 0; i < limit; i++ {
		m, _ := items[i].(map[string]any)
		title := strings.TrimSpace(firstString(m, "title", "name", "summary"))
		start := strings.TrimSpace(firstString(m, "start_at", "start", "starts_at", "date"))
		where := strings.TrimSpace(firstString(m, "location", "place"))
		line := ""
		if start != "" && title != "" {
			line = "- **" + start + "** — " + title
		} else if title != "" {
			line = "- " + title
		} else if start != "" {
			line = "- **" + start + "**"
		}
		if line == "" {
			continue
		}
		if where != "" {
			line += " · " + where
		}
		b.WriteString(line + "\n")
	}
	out := strings.TrimSpace(b.String())
	if out == "### Agenda" {
		return "Encontrei compromissos na agenda, mas não consegui montar uma lista legível. Quer que eu tente novamente com um limite maior?"
	}
	return out
}

func buildDealCards(deal map[string]any) suiteeCardsBlock {
	dealID := firstString(deal, "id")
	displayID := firstString(deal, "display_id", "displayId")
	status := firstString(deal, "status", "stage")
	dealType := firstString(deal, "type")
	value := nestedNumber(deal, "value")
	customerName := firstString(deal, "customer_name", "customerName")
	propertyID := firstString(deal, "property_id")
	ownerID := firstString(deal, "owner_id")
	customerID := firstString(deal, "customer_id")
	updatedAt := firstString(deal, "updated_at")

	title := strings.TrimSpace(displayID)
	if title == "" {
		title = strings.TrimSpace(dealID)
	}
	if title == "" {
		title = "Deal"
	}
	title = "Deal " + title

	sub := strings.TrimSpace(customerName)
	if sub == "" {
		sub = strings.TrimSpace(customerID)
	}
	if value > 0 {
		if sub == "" {
			sub = fmt.Sprintf("R$ %.0f", value)
		} else {
			sub = sub + " · " + fmt.Sprintf("R$ %.0f", value)
		}
	}

	badges := make([]string, 0, 4)
	if dealType != "" {
		badges = append(badges, humanizeDealType(dealType))
	}
	if status != "" {
		badges = append(badges, humanizeDealStage(status))
	}

	details := make([]suiteeCardDetail, 0, 6)
	if propertyID != "" {
		details = append(details, suiteeCardDetail{Label: "Imóvel", Value: propertyID})
	}
	if customerID != "" {
		details = append(details, suiteeCardDetail{Label: "Cliente", Value: customerID})
	}
	if ownerID != "" {
		details = append(details, suiteeCardDetail{Label: "Proprietário", Value: ownerID})
	}

	meta := make([]suiteeCardMetadata, 0, 2)
	if value > 0 {
		meta = append(meta, suiteeCardMetadata{Kind: "currency", Value: formatCurrencyBRLFromFloat(value)})
	}
	if updatedAt != "" {
		meta = append(meta, suiteeCardMetadata{Kind: "date", Value: updatedAt})
	}

	items := make([]suiteeCardItem, 0, 10)
	if dealID != "" {
		items = append(items, suiteeCardItem{
			Key:         dealID,
			Title:       title,
			Subtitle:    sub,
			Badges:      badges,
			StatusColor: statusColorFromStatus(status),
			OpenPath:    "/esteira/deals/" + dealID,
			Copy:        title,
			ActionPrompt: "Sugira os próximos passos imediatos para avançar este deal, considerando status e checklist.",
			Metadata:    meta,
			Details:     details,
		})
	}

	checklist, _ := deal["checklist"].([]any)
	if len(checklist) > 0 && dealID != "" {
		pending := 0
		approved := 0
		rejected := 0
		uploaded := 0
		for _, it := range checklist {
			m, _ := it.(map[string]any)
			switch strings.ToUpper(firstString(m, "status")) {
			case "APPROVED":
				approved++
			case "REJECTED":
				rejected++
			case "UPLOADED":
				uploaded++
			default:
				pending++
			}
		}
		if len(items) > 0 {
			if pending > 0 {
				items[0].Badges = append(items[0].Badges, fmt.Sprintf("%d pendente(s)", pending))
			}
			if rejected > 0 {
				items[0].Badges = append(items[0].Badges, fmt.Sprintf("%d reprovado(s)", rejected))
			}
			if approved > 0 {
				items[0].Badges = append(items[0].Badges, fmt.Sprintf("%d aprovado(s)", approved))
			}
			if uploaded > 0 {
				items[0].Badges = append(items[0].Badges, fmt.Sprintf("%d enviado(s)", uploaded))
			}
		}

		for i, it := range checklist {
			if len(items) >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			itemID := firstString(m, "id")
			name := firstString(m, "name")
			category := firstString(m, "category")
			st := firstString(m, "status")
			required := boolFromAny(m["required"])
			solicited := boolFromAny(m["solicited"])
			fileName := firstString(m, "file_name")
			reason := firstString(m, "rejection_reason")
			uploadedAt := firstString(m, "uploaded_at")
			solicitedAt := firstString(m, "solicited_at")

			b := make([]string, 0, 4)
			if category != "" {
				b = append(b, humanizeChecklistCategory(category))
			}
			if st != "" {
				b = append(b, humanizeChecklistStatus(st))
			}
			if required {
				b = append(b, "Obrigatório")
			}
			if solicited {
				b = append(b, "Solicitado")
			}

			meta := make([]suiteeCardMetadata, 0, 1)
			if uploadedAt != "" {
				meta = append(meta, suiteeCardMetadata{Kind: "date", Value: uploadedAt})
			} else if solicitedAt != "" {
				meta = append(meta, suiteeCardMetadata{Kind: "date", Value: solicitedAt})
			}

			det := make([]suiteeCardDetail, 0, 3)
			if fileName != "" {
				det = append(det, suiteeCardDetail{Label: "Arquivo", Value: fileName})
			}
			if reason != "" {
				det = append(det, suiteeCardDetail{Label: "Motivo", Value: reason})
			}

			title := strings.TrimSpace(name)
			if title == "" {
				title = "Item " + fmt.Sprintf("%d", i+1)
			}
			items = append(items, suiteeCardItem{
				Key:         itemID,
				Title:       title,
				Subtitle:    strings.TrimSpace(humanizeChecklistCategory(category)),
				Badges:      b,
				StatusColor: checklistStatusColor(st),
				OpenPath:    "/esteira/deals/" + dealID,
				Copy:        title + " — " + strings.TrimSpace(humanizeChecklistStatus(st)),
				ActionPrompt: "Sugira o próximo passo objetivo para este item do checklist (" + title + ") considerando o status atual.",
				Metadata:    meta,
				Details:     det,
			})
		}
	}

	titleBlock := "Deal"
	if len(checklist) > 0 {
		titleBlock = "Deal e checklist"
	}
	if len(items) == 0 {
		items = append(items, suiteeCardItem{
			Title: "Deal encontrado",
			Badges: []string{
				strings.TrimSpace(status),
			},
		})
	}
	return suiteeCardsBlock{Title: titleBlock, Items: items}
}

func checklistStatusColor(status string) string {
	s := strings.ToUpper(strings.TrimSpace(status))
	switch s {
	case "APPROVED":
		return "green"
	case "REJECTED":
		return "red"
	case "UPLOADED":
		return "yellow"
	case "PENDING":
		return "gray"
	default:
		return statusColorFromStatus(status)
	}
}

func formatCurrencyBRL(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	low := strings.ToLower(s)
	if strings.Contains(low, "r$") {
		return s
	}
	clean := make([]rune, 0, len(s))
	for _, r := range s {
		if (r >= '0' && r <= '9') || r == '.' || r == ',' {
			clean = append(clean, r)
		}
	}
	x := strings.ReplaceAll(string(clean), ".", "")
	x = strings.ReplaceAll(x, ",", ".")
	f, err := strconv.ParseFloat(x, 64)
	if err != nil || f <= 0 {
		return s
	}
	return formatCurrencyBRLFromFloat(f)
}

func formatCurrencyBRLFromFloat(f float64) string {
	if f <= 0 {
		return ""
	}
	n := int64(f + 0.5)
	return "R$ " + formatIntThousands(n)
}

func formatIntThousands(n int64) string {
	s := strconv.FormatInt(n, 10)
	if len(s) <= 3 {
		return s
	}
	var out []byte
	rem := len(s) % 3
	if rem == 0 {
		rem = 3
	}
	out = append(out, s[:rem]...)
	for i := rem; i < len(s); i += 3 {
		out = append(out, '.')
		out = append(out, s[i:i+3]...)
	}
	return string(out)
}

func humanizePropertyType(t string) string {
	s := strings.ToLower(strings.TrimSpace(t))
	switch s {
	case "apartment", "apartamento", "apto":
		return "Apartamento"
	case "house", "casa":
		return "Casa"
	case "commercial", "comercial":
		return "Comercial"
	case "land", "terreno":
		return "Terreno"
	default:
		return strings.TrimSpace(t)
	}
}

func humanizePropertyStatus(st string) string {
	s := strings.ToLower(strings.TrimSpace(st))
	switch s {
	case "prospecting", "captacao", "captação":
		return "Em captação"
	case "in_portfolio", "portfolio", "portfólio":
		return "Em portfólio"
	case "published", "anunciado":
		return "Anunciado"
	case "negotiation", "em_negociacao", "em_negociação":
		return "Em negociação"
	case "closed", "fechado":
		return "Fechado"
	case "sold", "vendido":
		return "Vendido"
	case "rented", "alugado":
		return "Alugado"
	default:
		return strings.TrimSpace(st)
	}
}

func humanizeDealStage(st string) string {
	s := strings.ToUpper(strings.TrimSpace(st))
	switch s {
	case "NEGOTIATION":
		return "Negociação"
	case "PROPOSAL":
		return "Proposta"
	case "ANALYSIS":
		return "Análise"
	case "CONTRACT":
		return "Contrato"
	case "CONVERTED":
		return "Convertido"
	case "CANCELLED":
		return "Cancelado"
	default:
		return strings.TrimSpace(st)
	}
}

func humanizeDealType(t string) string {
	s := strings.ToUpper(strings.TrimSpace(t))
	switch s {
	case "SALE":
		return "Venda"
	case "RENT":
		return "Locação"
	default:
		return strings.TrimSpace(t)
	}
}

func humanizeLeadStatus(st string) string {
	s := strings.ToLower(strings.TrimSpace(st))
	switch s {
	case "novo", "new":
		return "Novo"
	case "contato", "contact":
		return "Contato"
	case "agendado", "scheduled":
		return "Agendado"
	default:
		x := strings.TrimSpace(st)
		if x == "" {
			return ""
		}
		r := []rune(x)
		if len(r) == 0 {
			return ""
		}
		r[0] = []rune(strings.ToUpper(string(r[0])))[0]
		return string(r)
	}
}

func humanizeChecklistCategory(c string) string {
	s := strings.ToLower(strings.TrimSpace(c))
	switch s {
	case "identity":
		return "Identidade"
	case "income":
		return "Renda"
	case "property":
		return "Imóvel"
	case "contract":
		return "Contrato"
	case "other":
		return "Outros"
	default:
		return strings.TrimSpace(c)
	}
}

func humanizeChecklistStatus(st string) string {
	s := strings.ToUpper(strings.TrimSpace(st))
	switch s {
	case "PENDING":
		return "Pendente"
	case "SOLICITED":
		return "Solicitado"
	case "UPLOADED":
		return "Enviado"
	case "APPROVED":
		return "Aprovado"
	case "REJECTED":
		return "Reprovado"
	default:
		return strings.TrimSpace(st)
	}
}

func boolFromAny(v any) bool {
	switch t := v.(type) {
	case bool:
		return t
	case string:
		return strings.EqualFold(strings.TrimSpace(t), "true") || strings.TrimSpace(t) == "1" || strings.EqualFold(strings.TrimSpace(t), "yes")
	case float64:
		return t != 0
	case int:
		return t != 0
	case int64:
		return t != 0
	default:
		return false
	}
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
	StatusColor  string   `json:"status_color,omitempty"`
	OpenPath     string   `json:"open_path,omitempty"`
	Copy         string   `json:"copy,omitempty"`
	ActionPrompt string   `json:"action_prompt,omitempty"`
	Metadata     []suiteeCardMetadata `json:"metadata,omitempty"`
	Details      []suiteeCardDetail   `json:"details,omitempty"`
}

type suiteeCardMetadata struct {
	Kind  string `json:"kind"`
	Value string `json:"value"`
}

type suiteeCardDetail struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

type suiteeCardsBlock struct {
	Title string          `json:"title,omitempty"`
	Items []suiteeCardItem `json:"items"`
}

func statusColorFromStatus(status string) string {
	s := strings.ToLower(strings.TrimSpace(status))
	if s == "" {
		return ""
	}
	if strings.Contains(s, "cancel") || strings.Contains(s, "cancell") || strings.Contains(s, "perd") || strings.Contains(s, "lost") || strings.Contains(s, "reprov") || strings.Contains(s, "rejected") {
		return "red"
	}
	if strings.Contains(s, "sold") || strings.Contains(s, "vend") || strings.Contains(s, "rented") || strings.Contains(s, "alug") || strings.Contains(s, "inactive") || strings.Contains(s, "inativ") {
		return "gray"
	}
	if strings.Contains(s, "analysis") || strings.Contains(s, "analis") || strings.Contains(s, "proposal") || strings.Contains(s, "propos") || strings.Contains(s, "contract") || strings.Contains(s, "contrat") || strings.Contains(s, "negotiat") || strings.Contains(s, "negocia") {
		return "yellow"
	}
	if strings.Contains(s, "novo") || strings.Contains(s, "new") {
		return "yellow"
	}
	if strings.Contains(s, "available") || strings.Contains(s, "dispon") || strings.Contains(s, "published") || strings.Contains(s, "public") || strings.Contains(s, "contato") || strings.Contains(s, "agend") || strings.Contains(s, "convert") || strings.Contains(s, "won") {
		return "green"
	}
	return "gray"
}

func nestedString(m map[string]any, keys ...string) string {
	var cur any = m
	for _, k := range keys {
		obj, ok := cur.(map[string]any)
		if !ok {
			return ""
		}
		cur = obj[k]
	}
	if s, ok := cur.(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}

func nestedNumber(m map[string]any, keys ...string) float64 {
	var cur any = m
	for _, k := range keys {
		obj, ok := cur.(map[string]any)
		if !ok {
			return 0
		}
		cur = obj[k]
	}
	switch t := cur.(type) {
	case float64:
		return t
	case int:
		return float64(t)
	case int64:
		return float64(t)
	case json.Number:
		f, _ := t.Float64()
		return f
	default:
		return 0
	}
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
