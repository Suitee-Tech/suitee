package services

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-ai/internal/a2ui"
	"github.com/oginoino/toca/toca-ai/internal/domain"
	"github.com/oginoino/toca/toca-ai/internal/privacy"
)

// callAuthorizedTool executa a tool depois de checar a permissão do domínio
// (P1/A8). Negado → devolve erro de ferramenta em vez de executar: o modelo vê a
// recusa e o usuário não recebe um efeito que o papel dele não permite.
func (s *ChatService) callAuthorizedTool(ctx context.Context, session *MCPSession, name string, args any) (string, bool, error) {
	if err := s.authorizeToolCall(ctx, name); err != nil {
		return "permission denied for tool " + name, true, nil
	}
	return s.mcp.CallTool(ctx, session, name, args)
}

// executeMCPTool applies detokenization just-in-time for MCP, truncates & tokenizes
// tool output before entering LLM context, and persists/emits only irreversibly masked
// arguments and previews.
func (s *ChatService) executeMCPTool(
	ctx context.Context,
	session *MCPSession,
	shield *privacy.Session,
	tenantID string,
	accountID string,
	convID string,
	toolName string,
	callID string,
	tokenizedArgs any,
	submittedInputs map[string]any,
	emit SSEEmitter,
) (string, bool) {
	start := time.Now()

	execArgs := tokenizedArgs
	if shield != nil {
		baseMap, _ := tokenizedArgs.(map[string]any)
		if baseMap == nil {
			baseMap = map[string]any{}
		}
		var resolved map[string]any
		var err error
		if submittedInputs != nil {
			resolved, err = shield.PreserveOrDetokenizeArgs(baseMap, submittedInputs)
		} else {
			resolved, err = shield.DetokenizeMap(baseMap)
		}
		if err != nil {
			maskedPreview := "token de proteção inválido ou expirado para esta sessão"
			if emit != nil {
				_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: callID, ResultPreview: maskedPreview, HasError: true})
			}
			s.recordToolInvocation(ctx, tenantID, accountID, convID, toolName, shield.MaskArgsForPersistence(tokenizedArgs), maskedPreview, false, true, int(time.Since(start).Milliseconds()))
			return maskedPreview, true
		}
		execArgs = resolved
	}

	rawOut, hasError, _ := s.callAuthorizedTool(ctx, session, toolName, execArgs)
	rawOut = truncateToolResult(rawOut)
	if errors.Is(ctx.Err(), context.DeadlineExceeded) && (rawOut == "" || !hasError) {
		rawOut = "tool " + toolName + " timed out"
		hasError = true
	}
	duration := time.Since(start)

	llmOut := rawOut
	maskedPreview := strings.TrimSpace(rawOut)
	var maskedArgs any = tokenizedArgs
	if shield != nil {
		llmOut = shield.TokenizeJSONText(rawOut, entityHintFromToolName(toolName))
		maskedPreview = shield.FormatSummaryForPersistence(llmOut, 200)
		maskedArgs = shield.MaskArgsForPersistence(execArgs)
	} else if len([]rune(maskedPreview)) > 200 {
		maskedPreview = string([]rune(maskedPreview)[:200])
	}

	if emit != nil {
		_ = emit("tool_end", domain.ToolEndEvent{ToolCallID: callID, ResultPreview: maskedPreview, HasError: hasError})
	}
	s.recordToolInvocation(ctx, tenantID, accountID, convID, toolName, maskedArgs, maskedPreview, !hasError, hasError, int(duration.Milliseconds()))

	return llmOut, hasError
}

func (s *ChatService) emitAndPersistAssistantReply(
	ctx context.Context,
	shield *privacy.Session,
	tenantID string,
	accountID string,
	convID string,
	llmContent string,
	toolCallsJSON map[string]any,
	usage DeepseekChatUsage,
	emit SSEEmitter,
) error {
	displayContent := llmContent
	persistedContent := llmContent
	var revealableDomain []domain.RevealablePII

	if shield != nil {
		var revealTokens []privacy.RevealableToken
		displayContent, revealTokens = formatAssistantContentForDisplay(shield, llmContent)
		persistedContent = shield.FormatForPersistence(llmContent)
		if err := shield.Save(ctx); err != nil {
			logger.Error("Failed to persist PII vault", "error", err.Error(), "tenant_id", tenantID, "conversation_id", convID)
		}
		if len(revealTokens) > 0 {
			revealableDomain = make([]domain.RevealablePII, 0, len(revealTokens))
			for _, rt := range revealTokens {
				revealableDomain = append(revealableDomain, domain.RevealablePII{
					Token:        rt.Token,
					Kind:         string(rt.Kind),
					Masked:       rt.Masked,
					TargetEntity: rt.TargetEntity,
					TargetID:     rt.TargetID,
				})
			}
		}
	}

	msgID := uuid.NewString()
	var a2uiEnvelopes []a2ui.Envelope
	if a2ui.IsEnabled() {
		cleanedDisplay, envs := a2ui.ExtractAndBuildSurfaces("msg-"+msgID, displayContent)
		if len(envs) > 0 {
			displayContent = cleanedDisplay
			a2uiEnvelopes = envs
		}
	}

	if err := s.persistMessage(ctx, emit, convID, &domain.Message{
		ID:             msgID,
		TenantID:       tenantID,
		ConversationID: convID,
		Role:           domain.RoleAssistant,
		Content:        persistedContent,
		ToolCalls:      toolCallsJSON,
		TokensIn:       usage.PromptTokens,
		TokensOut:      usage.CompletionTokens,
	}); err != nil {
		return err
	}

	if emit != nil {
		for _, env := range a2uiEnvelopes {
			_ = emit("a2ui", env)
		}
		payload := map[string]any{
			"conversation_id": convID,
			"content":         displayContent,
		}
		if len(revealableDomain) > 0 {
			payload["revealable_pii"] = revealableDomain
		}
		if len(a2uiEnvelopes) > 0 {
			payload["a2ui_envelopes"] = a2uiEnvelopes
		}
		_ = emit("message", payload)
		_ = emit("done", map[string]any{"conversation_id": convID})
	}
	return nil
}

// formatAssistantContentForDisplay keeps ```suitee_cards and ```suitee_action JSON
// blocks structurally valid even when an operational name contains quotes or escapes.
func formatAssistantContentForDisplay(shield *privacy.Session, content string) (string, []privacy.RevealableToken) {
	if !strings.Contains(content, "```suitee_") {
		return shield.FormatForUserDisplay(content)
	}

	var allReveal []privacy.RevealableToken
	seen := make(map[string]struct{})
	addReveal := func(list []privacy.RevealableToken) {
		for _, item := range list {
			if _, ok := seen[item.Token]; ok {
				continue
			}
			seen[item.Token] = struct{}{}
			allReveal = append(allReveal, item)
		}
	}

	var out strings.Builder
	rest := content
	for {
		idx := strings.Index(rest, "```suitee_")
		if idx < 0 {
			formatted, rev := shield.FormatForUserDisplay(rest)
			addReveal(rev)
			out.WriteString(formatted)
			break
		}
		prefix, revPrefix := shield.FormatForUserDisplay(rest[:idx])
		addReveal(revPrefix)
		out.WriteString(prefix)

		afterStart := rest[idx:]
		nl := strings.IndexByte(afterStart, '\n')
		if nl < 0 {
			formatted, rev := shield.FormatForUserDisplay(afterStart)
			addReveal(rev)
			out.WriteString(formatted)
			break
		}
		header := afterStart[:nl+1]
		bodyAndRest := afterStart[nl+1:]
		endIdx := strings.Index(bodyAndRest, "```")
		if endIdx < 0 {
			formatted, rev := shield.FormatForUserDisplay(afterStart)
			addReveal(rev)
			out.WriteString(formatted)
			break
		}

		jsonBody := strings.TrimSpace(bodyAndRest[:endIdx])
		var parsed any
		if err := json.Unmarshal([]byte(jsonBody), &parsed); err == nil {
			formattedNode := formatJSONStringsForDisplay(shield, parsed, addReveal)
			if encoded, err := json.MarshalIndent(formattedNode, "", "  "); err == nil {
				out.WriteString(header)
				out.Write(encoded)
				out.WriteString("\n```")
			} else {
				formatted, rev := shield.FormatForUserDisplay(afterStart[:nl+1+endIdx+3])
				addReveal(rev)
				out.WriteString(formatted)
			}
		} else {
			formatted, rev := shield.FormatForUserDisplay(afterStart[:nl+1+endIdx+3])
			addReveal(rev)
			out.WriteString(formatted)
		}

		rest = bodyAndRest[endIdx+3:]
	}
	return out.String(), allReveal
}

func formatJSONStringsForDisplay(shield *privacy.Session, node any, addReveal func([]privacy.RevealableToken)) any {
	switch val := node.(type) {
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, child := range val {
			out[k] = formatJSONStringsForDisplay(shield, child, addReveal)
		}
		return out
	case []any:
		out := make([]any, len(val))
		for i, child := range val {
			out[i] = formatJSONStringsForDisplay(shield, child, addReveal)
		}
		return out
	case string:
		formatted, rev := shield.FormatForUserDisplay(val)
		addReveal(rev)
		return formatted
	default:
		return node
	}
}

func entityHintFromToolName(toolName string) string {
	lower := strings.ToLower(strings.TrimSpace(toolName))
	switch {
	case strings.Contains(lower, "lead"):
		return "lead"
	case strings.Contains(lower, "deal"):
		return "deal"
	case strings.Contains(lower, "propert"):
		return "property"
	case strings.Contains(lower, "broker"):
		return "broker"
	case strings.Contains(lower, "contract"):
		return "contract"
	case strings.Contains(lower, "document"):
		return "document"
	case strings.Contains(lower, "charge") || strings.Contains(lower, "transfer") ||
		strings.Contains(lower, "transaction") || strings.Contains(lower, "invoice") ||
		strings.Contains(lower, "fiscal") || strings.Contains(lower, "financial") ||
		strings.Contains(lower, "delinquency"):
		return "financial"
	case strings.Contains(lower, "appointment") || strings.Contains(lower, "calendar") ||
		strings.Contains(lower, "inspection"):
		return "appointment"
	default:
		return ""
	}
}

func (s *ChatService) tryExecutePendingToolCall(
	ctx context.Context,
	session *MCPSession,
	shield *privacy.Session,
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

	baseArgs := enrichToolArgsForScreen(tc.Function.Name, parseToolArgs(tc.Function.Arguments), screenContext)

	if emit != nil {
		_ = emit("tool_start", domain.ToolEvent{ToolName: tc.Function.Name, ToolCallID: tc.ID})
	}

	llmOut, _ := s.executeMCPTool(ctx, session, shield, tenantID, accountID, conversationID, tc.Function.Name, tc.ID, baseArgs, confirm.Inputs, emit)
	if shield != nil {
		_ = shield.Save(ctx)
	}

	persistedToolContent := llmOut
	if shield != nil {
		persistedToolContent = shield.FormatForPersistence(llmOut)
	}
	if err := s.persistMessage(ctx, emit, conversationID, &domain.Message{
		ID:             uuid.NewString(),
		TenantID:       tenantID,
		ConversationID: conversationID,
		Role:           domain.RoleTool,
		Content:        persistedToolContent,
		ToolCallID:     tc.ID,
		ToolName:       tc.Function.Name,
	}); err != nil {
		return true
	}

	messages = append(messages, DeepseekMessage{
		Role:       "tool",
		ToolCallID: tc.ID,
		Name:       tc.Function.Name,
		Content:    llmOut,
	})

	messages = append(messages, DeepseekMessage{
		Role: "system",
		Content: "Instruções: o usuário confirmou a execução da ação proposta anteriormente. " +
			"Responda diretamente com o resultado e próximos passos objetivos. Não cumprimente e não descreva capacidades.",
	})

	messages = sanitizeHistoryForDeepseek(messages)
	messages = budgetHistoryForDeepseek(messages)
	assistant, usage, err := s.deepseek.ChatNoTools(ctx, messages, s.maxTokens)
	if err != nil {
		logger.Error("Chat confirmation DeepSeek completion failed", "error", err.Error(), "tenant_id", tenantID, "conversation_id", conversationID)
		if emit != nil {
			_ = emit("error", domain.ErrorEvent{Message: "Não foi possível concluir a resposta da IA após a confirmação."})
			_ = emit("done", map[string]any{"conversation_id": conversationID})
		}
		return true
	}

	content := sanitizeAssistantOutput(strings.TrimSpace(assistant.Content))
	_ = s.emitAndPersistAssistantReply(ctx, shield, tenantID, accountID, conversationID, content, nil, usage, emit)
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
	if err := s.toolInvRepo.Create(context.WithoutCancel(ctx), &domain.ToolInvocation{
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
