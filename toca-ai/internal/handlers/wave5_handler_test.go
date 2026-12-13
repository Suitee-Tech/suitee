package handlers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-ai/internal/privacy"
	"github.com/oginoino/toca/toca-ai/internal/services"
)

type nonFlusherWriter struct {
	header http.Header
	code   int
	body   strings.Builder
}

func (w *nonFlusherWriter) Header() http.Header         { return w.header }
func (w *nonFlusherWriter) Write(p []byte) (int, error) { return w.body.Write(p) }
func (w *nonFlusherWriter) WriteHeader(statusCode int)  { w.code = statusCode }

func TestConversationHandler_RevealPII_RootProfileAndBrokerTicketEntities(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx := context.Background()
	store := privacy.NewMemoryVaultStore()
	scope := privacy.Scope{TenantID: "t-1", AccountID: "acc-owner", ConversationID: "conv-rb"}

	sess, err := privacy.NewSession(ctx, store, scope)
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	_ = sess.TokenizeJSON(map[string]any{"email": "broker@cariri.com.br"}, "broker")
	_ = sess.TokenizeJSON(map[string]any{"phone": "(11) 97777-6666"}, "ticket")
	if err := sess.Save(ctx); err != nil {
		t.Fatalf("Save: %v", err)
	}

	h := NewConversationHandler(nil).
		WithPrivacyStore(store).
		WithPermissionProvider(stubRevealPermProvider{roles: map[string]bool{}})

	for _, tok := range []string{"«PII:EMAIL:1»", "«PII:FONE:1»"} {
		r := gin.New()
		r.POST("/ai/conversations/:id/pii/reveal", func(c *gin.Context) {
			reqCtx := appCtx.WithTenantID(c.Request.Context(), "t-1")
			reqCtx = appCtx.WithAccountID(reqCtx, "acc-owner")
			reqCtx = appCtx.WithUserPermission(reqCtx, "owner")
			c.Request = c.Request.WithContext(reqCtx)
			h.RevealPII(c)
		})
		req := httptest.NewRequest(http.MethodPost, "/ai/conversations/conv-rb/pii/reveal", strings.NewReader(`{"token":"`+tok+`"}`))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("owner root profile failed reveal for %s: %d %s", tok, w.Code, w.Body.String())
		}
	}
}

func TestChatHandler_PreStreamValidationDoesNotWriteSSEHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	chatSvc := services.NewChatService(
		nil,
		nil,
		services.NewPromptBuilder(),
		failingConversationRepo{err: errors.New("unused")},
		nil,
		1,
		512,
	)
	h := NewChatHandler(chatSvc, services.NewMCPClient(""))

	t.Run("missing tenant returns 401 JSON without SSE headers", func(t *testing.T) {
		r := gin.New()
		r.POST("/chat", h.Chat)
		req := httptest.NewRequest(http.MethodPost, "/chat", strings.NewReader(`{"message":"oi"}`))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 when tenant missing, got %d body=%s", w.Code, w.Body.String())
		}
		if ct := w.Header().Get("Content-Type"); strings.Contains(ct, "text/event-stream") {
			t.Fatalf("SSE headers written before validation passed: %q", ct)
		}
	})

	t.Run("blank message returns 400 JSON without SSE headers", func(t *testing.T) {
		r := gin.New()
		r.POST("/chat", func(c *gin.Context) {
			reqCtx := appCtx.WithTenantID(c.Request.Context(), "t-1")
			reqCtx = appCtx.WithAccountID(reqCtx, "acc-1")
			reqCtx = appCtx.WithAuthToken(reqCtx, "tok-1")
			c.Request = c.Request.WithContext(reqCtx)
			h.Chat(c)
		})
		req := httptest.NewRequest(http.MethodPost, "/chat", strings.NewReader(`{"message":"   "}`))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for blank message, got %d body=%s", w.Code, w.Body.String())
		}
		if ct := w.Header().Get("Content-Type"); strings.Contains(ct, "text/event-stream") {
			t.Fatalf("SSE headers written before payload validation: %q", ct)
		}
	})
}
