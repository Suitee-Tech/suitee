package service

import (
	"context"
	"encoding/json"
	"strings"
	"sync"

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
		})
	}

	system := DeepseekMessage{Role: "system", Content: s.prompts.SystemPrompt(tenantID, accountID, hasMCP)}
	messages := make([]DeepseekMessage, 0, len(history)+2)
	messages = append(messages, system)
	for _, m := range history {
		messages = append(messages, toDeepseekMessage(m))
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
