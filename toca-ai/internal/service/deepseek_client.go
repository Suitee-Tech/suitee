package service

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
)

type DeepseekTool struct {
	Type     string                `json:"type"`
	Function DeepseekToolFunction   `json:"function"`
}

type DeepseekToolFunction struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Parameters  any    `json:"parameters"`
}

type DeepseekMessage struct {
	Role       string             `json:"role"`
	Content    string             `json:"content,omitempty"`
	ToolCalls  []DeepseekToolCall  `json:"tool_calls,omitempty"`
	ToolCallID string             `json:"tool_call_id,omitempty"`
	Name       string             `json:"name,omitempty"`
}

type DeepseekToolCall struct {
	ID       string                `json:"id"`
	Type     string                `json:"type"`
	Function DeepseekToolCallFunc   `json:"function"`
}

type DeepseekToolCallFunc struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

type DeepseekChatUsage struct {
	PromptTokens     int `json:"prompt_tokens"`
	CompletionTokens int `json:"completion_tokens"`
	TotalTokens      int `json:"total_tokens"`
}

type DeepseekClient struct {
	httpClient *clients.HTTPClient
	apiKey     string
	model      string
}

func NewDeepseekClient(apiKey, baseURL, model string, timeout time.Duration) *DeepseekClient {
	httpClient := clients.NewHTTPClient(strings.TrimRight(baseURL, "/"),
		clients.WithTimeout(timeout),
		clients.WithHeaders(func(h http.Header) {
			h.Set("Authorization", "Bearer "+apiKey)
		}),
	)
	return &DeepseekClient{
		httpClient: httpClient,
		apiKey:     apiKey,
		model:      model,
	}
}

type deepseekChatRequest struct {
	Model       string           `json:"model"`
	Messages    []DeepseekMessage `json:"messages"`
	Tools       []DeepseekTool    `json:"tools,omitempty"`
	ToolChoice  string           `json:"tool_choice,omitempty"`
	MaxTokens   int              `json:"max_tokens,omitempty"`
	Temperature float64          `json:"temperature,omitempty"`
	Stream      bool             `json:"stream,omitempty"`
}

type deepseekChatResponse struct {
	Choices []struct {
		Message DeepseekMessage `json:"message"`
	} `json:"choices"`
	Usage DeepseekChatUsage `json:"usage"`
}

func (c *DeepseekClient) Chat(ctx context.Context, messages []DeepseekMessage, tools []DeepseekTool, maxTokens int) (DeepseekMessage, DeepseekChatUsage, error) {
	req := deepseekChatRequest{
		Model:       c.model,
		Messages:    messages,
		Tools:       tools,
		ToolChoice:  "auto",
		MaxTokens:   maxTokens,
		Temperature: 0.2,
		Stream:      false,
	}

	resp, err := c.httpClient.Do(ctx, http.MethodPost, "/chat/completions", req)
	if err != nil {
		return DeepseekMessage{}, DeepseekChatUsage{}, err
	}
	defer resp.Body.Close()

	b, err := io.ReadAll(resp.Body)
	if err != nil {
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("failed to read deepseek response: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg := strings.TrimSpace(string(b))
		if len(msg) > 500 {
			msg = msg[:500]
		}
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("deepseek error status=%d body=%s", resp.StatusCode, msg)
	}

	var out deepseekChatResponse
	if err := json.Unmarshal(b, &out); err != nil {
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("failed to parse deepseek response: %w", err)
	}
	if len(out.Choices) == 0 {
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("deepseek returned no choices")
	}
	return out.Choices[0].Message, out.Usage, nil
}

func (c *DeepseekClient) ChatNoTools(ctx context.Context, messages []DeepseekMessage, maxTokens int) (DeepseekMessage, DeepseekChatUsage, error) {
	req := deepseekChatRequest{
		Model:       c.model,
		Messages:    messages,
		ToolChoice:  "none",
		MaxTokens:   maxTokens,
		Temperature: 0.2,
		Stream:      false,
	}

	resp, err := c.httpClient.Do(ctx, http.MethodPost, "/chat/completions", req)
	if err != nil {
		return DeepseekMessage{}, DeepseekChatUsage{}, err
	}
	defer resp.Body.Close()

	b, err := io.ReadAll(resp.Body)
	if err != nil {
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("failed to read deepseek response: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg := strings.TrimSpace(string(b))
		if len(msg) > 500 {
			msg = msg[:500]
		}
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("deepseek error status=%d body=%s", resp.StatusCode, msg)
	}

	var out deepseekChatResponse
	if err := json.Unmarshal(b, &out); err != nil {
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("failed to parse deepseek response: %w", err)
	}
	if len(out.Choices) == 0 {
		return DeepseekMessage{}, DeepseekChatUsage{}, fmt.Errorf("deepseek returned no choices")
	}
	return out.Choices[0].Message, out.Usage, nil
}
