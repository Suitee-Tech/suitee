package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	domain "github.com/oginoino/toca/toca-ai/internal/domain"
	"github.com/oginoino/toca/toca-ai/internal/services"
)

type failingConversationRepo struct {
	err error
}

func (r failingConversationRepo) CreateConversation(context.Context, *domain.Conversation) error {
	return r.err
}
func (r failingConversationRepo) ListConversations(context.Context, string, string, int) ([]domain.Conversation, error) {
	return nil, r.err
}
func (r failingConversationRepo) SoftDeleteConversation(context.Context, string, string, string) (bool, error) {
	return false, r.err
}
func (r failingConversationRepo) SoftDeleteAllConversations(context.Context, string, string) (int, error) {
	return 0, r.err
}
func (r failingConversationRepo) CreateMessage(context.Context, *domain.Message) error {
	return r.err
}
func (r failingConversationRepo) ListMessages(context.Context, string, string, string, int) ([]domain.Message, error) {
	return nil, r.err
}

func TestChatHandler_ToolsRedactsConnectError(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := NewChatHandler(nil, services.NewMCPClient(""))

	r := gin.New()
	r.GET("/tools", func(c *gin.Context) {
		ctx := appCtx.WithTenantID(c.Request.Context(), "tenant-1")
		ctx = appCtx.WithAuthToken(ctx, "secret-token")
		c.Request = c.Request.WithContext(ctx)
		h.Tools(c)
	})

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/tools", nil))
	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d body=%s", w.Code, w.Body.String())
	}
	var payload map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if payload["error"] != "Serviço MCP temporariamente indisponível." {
		t.Fatalf("unexpected error payload: %#v", payload["error"])
	}
	if strings.Contains(w.Body.String(), "mcp server url not configured") {
		t.Fatalf("raw error detail leaked to client: %s", w.Body.String())
	}
}

func TestChatHandler_ReleaseDebugGating(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("APP_ENV", "production")

	chatSvc := services.NewChatService(
		nil,
		nil,
		services.NewPromptBuilder(),
		failingConversationRepo{err: errors.New("pq: secret SQL constraint details")},
		nil,
		1,
		512,
	)
	h := NewChatHandler(chatSvc, services.NewMCPClient(""))

	runChat := func(role string, debugHeader string) *httptest.ResponseRecorder {
		r := gin.New()
		r.POST("/chat", func(c *gin.Context) {
			ctx := appCtx.WithTenantID(c.Request.Context(), "tenant-1")
			ctx = appCtx.WithAccountID(ctx, "acc-1")
			ctx = appCtx.WithAuthToken(ctx, "tok-1")
			ctx = appCtx.WithUserRole(ctx, role)
			c.Request = c.Request.WithContext(ctx)
			h.Chat(c)
		})
		req := httptest.NewRequest(http.MethodPost, "/chat", strings.NewReader(`{"message":"oi"}`))
		req.Header.Set("Content-Type", "application/json")
		if debugHeader != "" {
			req.Header.Set("X-Debug", debugHeader)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	t.Run("broker with X-Debug in production receives no debug string", func(t *testing.T) {
		w := runChat("broker", "1")
		if strings.Contains(w.Body.String(), "pq: secret SQL") {
			t.Fatalf("non-privileged user received internal debug error in release mode: %s", w.Body.String())
		}
		if !strings.Contains(w.Body.String(), "event: error") || !strings.Contains(w.Body.String(), "event: done") {
			t.Fatalf("expected SSE error+done events, got: %s", w.Body.String())
		}
	})

	t.Run("admin with X-Debug in production receives debug string", func(t *testing.T) {
		w := runChat("admin", "1")
		if !strings.Contains(w.Body.String(), `"debug"`) {
			t.Fatalf("expected debug field for privileged admin with X-Debug=1, got: %s", w.Body.String())
		}
	})
}
