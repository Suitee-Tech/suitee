package domain

type ChatRequest struct {
	ConversationID string `json:"conversation_id,omitempty"`
	Message        string `json:"message"`
	ScreenContext  any    `json:"screen_context,omitempty"`
}

type ToolEvent struct {
	ToolName   string `json:"tool_name"`
	ToolCallID string `json:"tool_call_id"`
}

type ToolEndEvent struct {
	ToolCallID     string `json:"tool_call_id"`
	ResultPreview  string `json:"result_preview"`
	HasError       bool   `json:"has_error,omitempty"`
}

type MessageStartEvent struct {
	ConversationID string `json:"conversation_id"`
	MCPConnected   bool   `json:"mcp_connected"`
	ToolsCount     int    `json:"tools_count"`
	Build          string `json:"build,omitempty"`
}

type ErrorEvent struct {
	Message string `json:"message"`
}
