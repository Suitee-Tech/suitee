package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/audit"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-ai/internal/privacy"
)

type stubRevealPermProvider struct {
	roles map[string]bool
	err   error
}

func (p stubRevealPermProvider) GetRolesMap(_ context.Context, _ string, _ string) (map[string]bool, error) {
	if p.err != nil {
		return nil, p.err
	}
	return p.roles, nil
}

func TestConversationHandler_RevealPII_PolicyAuditAndRateLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx := context.Background()
	store := privacy.NewMemoryVaultStore()
	scope := privacy.Scope{TenantID: "t-1", AccountID: "acc-1", ConversationID: "conv-1"}

	sess, err := privacy.NewSession(ctx, store, scope)
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	_ = sess.TokenizeJSON(map[string]any{
		"id":      "lead-99",
		"name":    "Bruno Cariri",
		"cpf":     "123.456.789-09",
		"pix_key": "chave-pix-1234",
		"email":   "bruno@cariri.com.br",
		"phone":   "(85) 99876-5432",
	}, "lead")
	if err := sess.Save(ctx); err != nil {
		t.Fatalf("Save: %v", err)
	}

	var audited []audit.Entry
	cleanup := audit.SetTestSink(func(e audit.Entry) {
		audited = append(audited, e)
	})
	defer cleanup()

	h := NewConversationHandler(nil).
		WithPrivacyStore(store).
		WithPermissionProvider(stubRevealPermProvider{roles: map[string]bool{"corretor": true}})

	perform := func(convID, accountID, role, token string) *httptest.ResponseRecorder {
		r := gin.New()
		r.POST("/ai/conversations/:id/pii/reveal", func(c *gin.Context) {
			reqCtx := appCtx.WithTenantID(c.Request.Context(), "t-1")
			reqCtx = appCtx.WithAccountID(reqCtx, accountID)
			reqCtx = appCtx.WithFunctionalRole(reqCtx, role)
			c.Request = c.Request.WithContext(reqCtx)
			h.RevealPII(c)
		})
		body, _ := json.Marshal(map[string]string{"token": token})
		req := httptest.NewRequest(http.MethodPost, "/ai/conversations/"+convID+"/pii/reveal", strings.NewReader(string(body)))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	// 1. TierAlwaysMasked (CPF, PIX) MUST return 403 and zero raw value.
	for _, tok := range []string{"«PII:CPF:1»", "«PII:PIX:1»"} {
		w := perform("conv-1", "acc-1", "corretor", tok)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for %s, got %d body=%s", tok, w.Code, w.Body.String())
		}
		if strings.Contains(w.Body.String(), "123.456.789-09") || strings.Contains(w.Body.String(), "chave-pix-1234") {
			t.Fatalf("forbidden reveal leaked raw PII: %s", w.Body.String())
		}
	}

	// 2. Other user in same tenant receives 404 (isolated vault scope).
	wOther := perform("conv-1", "acc-2", "corretor", "«PII:EMAIL:1»")
	if wOther.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for another user's vault, got %d", wOther.Code)
	}

	// 3. Role without domain read permission (`leads:read`) receives 403.
	wDenied := perform("conv-1", "acc-1", "marketing", "«PII:EMAIL:1»")
	if wDenied.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unauthorized role, got %d body=%s", wDenied.Code, wDenied.Body.String())
	}

	// 4. Authorized role reveals revealable email -> 200 + audited without raw PII in audit entry.
	wOK := perform("conv-1", "acc-1", "corretor", "«PII:EMAIL:1»")
	if wOK.Code != http.StatusOK {
		t.Fatalf("expected 200 for authorized reveal, got %d body=%s", wOK.Code, wOK.Body.String())
	}
	if !strings.Contains(wOK.Body.String(), "bruno@cariri.com.br") {
		t.Fatalf("expected revealed email value, got: %s", wOK.Body.String())
	}
	if cc := wOK.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", cc)
	}
	if len(audited) == 0 {
		t.Fatal("expected audit event for PII reveal")
	}
	lastAudit := audited[len(audited)-1]
	if lastAudit.Action != "ai.pii.revealed" || lastAudit.EntityType != "Lead" || lastAudit.EntityID != "lead-99" {
		t.Fatalf("unexpected audit entry: %+v", lastAudit)
	}
	auditJSON, _ := json.Marshal(lastAudit)
	if strings.Contains(string(auditJSON), "bruno@cariri.com.br") {
		t.Fatalf("audit entry leaked raw PII value: %s", string(auditJSON))
	}
}

func TestConversationHandler_RevealPII_FailClosedOnUnknownEntityAndCheckPermBeforeQuota(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx := context.Background()
	store := privacy.NewMemoryVaultStore()
	scope := privacy.Scope{TenantID: "t-1", AccountID: "acc-1", ConversationID: "conv-2"}

	sess, err := privacy.NewSession(ctx, store, scope)
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	_ = sess.TokenizeJSON(map[string]any{"email": "lead@cariri.com.br"}, "lead")
	_ = sess.TokenizeJSON(map[string]any{"phone": "(85) 99999-1111"}, "unknown_entity")
	if err := sess.Save(ctx); err != nil {
		t.Fatalf("Save: %v", err)
	}

	h := NewConversationHandler(nil).
		WithPrivacyStore(store).
		WithPermissionProvider(stubRevealPermProvider{roles: map[string]bool{"corretor": true}})

	perform := func(role, token string) *httptest.ResponseRecorder {
		r := gin.New()
		r.POST("/ai/conversations/:id/pii/reveal", func(c *gin.Context) {
			reqCtx := appCtx.WithTenantID(c.Request.Context(), "t-1")
			reqCtx = appCtx.WithAccountID(reqCtx, "acc-1")
			reqCtx = appCtx.WithFunctionalRole(reqCtx, role)
			c.Request = c.Request.WithContext(reqCtx)
			h.RevealPII(c)
		})
		body, _ := json.Marshal(map[string]string{"token": token})
		req := httptest.NewRequest(http.MethodPost, "/ai/conversations/conv-2/pii/reveal", strings.NewReader(string(body)))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	// Unknown targetEntity must fail closed (403), even for permitted role.
	if w := perform("corretor", "«PII:FONE:1»"); w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unmapped target entity, got %d (%s)", w.Code, w.Body.String())
	}

	// Unauthorized role probes beyond RevealLimit must receive 403 and NOT exhaust authorized quota.
	for i := 0; i < privacy.RevealLimit+2; i++ {
		if w := perform("marketing", "«PII:EMAIL:1»"); w.Code != http.StatusForbidden {
			t.Fatalf("probe #%d expected 403 before rate limit, got %d (%s)", i, w.Code, w.Body.String())
		}
	}
	if w := perform("corretor", "«PII:EMAIL:1»"); w.Code != http.StatusOK {
		t.Fatalf("expected 200 after denied probes, got %d (%s)", w.Code, w.Body.String())
	}
}

func TestConversationHandler_RevealPII_ChatSourceAndPromotionToLead(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx := context.Background()
	store := privacy.NewMemoryVaultStore()
	scope := privacy.Scope{TenantID: "t-1", AccountID: "acc-owner", ConversationID: "conv-chat-promo"}

	sess, err := privacy.NewSession(ctx, store, scope)
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	_ = sess.TokenizeText("Email contato@exemplo.com.br tel (11) 98888-3843 CPF 123.456.789-09", "chat", "")
	_ = sess.TokenizeJSON(map[string]any{"email": "promoted@exemplo.com.br"}, "chat")
	_ = sess.TokenizeJSON(map[string]any{"id": "lead-promo", "email": "promoted@exemplo.com.br"}, "lead")
	_ = sess.TokenizeJSON(map[string]any{"phone": "(11) 97777-0000"}, "unknown_entity")
	if err := sess.Save(ctx); err != nil {
		t.Fatalf("Save: %v", err)
	}

	var audited []audit.Entry
	cleanup := audit.SetTestSink(func(e audit.Entry) { audited = append(audited, e) })
	defer cleanup()

	h := NewConversationHandler(nil).
		WithPrivacyStore(store).
		WithPermissionProvider(stubRevealPermProvider{roles: map[string]bool{"corretor": true}})

	perform := func(accountID, userPerm, role, token string) *httptest.ResponseRecorder {
		r := gin.New()
		r.POST("/ai/conversations/:id/pii/reveal", func(c *gin.Context) {
			reqCtx := appCtx.WithTenantID(c.Request.Context(), "t-1")
			reqCtx = appCtx.WithAccountID(reqCtx, accountID)
			if userPerm != "" {
				reqCtx = appCtx.WithUserPermission(reqCtx, userPerm)
			}
			if role != "" {
				reqCtx = appCtx.WithFunctionalRole(reqCtx, role)
			}
			c.Request = c.Request.WithContext(reqCtx)
			h.RevealPII(c)
		})
		body, _ := json.Marshal(map[string]string{"token": token})
		req := httptest.NewRequest(http.MethodPost, "/ai/conversations/conv-chat-promo/pii/reveal", strings.NewReader(string(body)))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	// Legacy "chat" token (user-authored in their own vault) reveals for owner, stays isolated (404) for others.
	if w := perform("acc-owner", "owner", "", "«PII:EMAIL:1»"); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "contato@exemplo.com.br") {
		t.Fatalf("expected 200 for owner revealing own chat email, got %d (%s)", w.Code, w.Body.String())
	}
	if w := perform("acc-other", "owner", "", "«PII:EMAIL:1»"); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for other user on chat token, got %d", w.Code)
	}
	// CPF typed in chat must remain always masked (403).
	if w := perform("acc-owner", "owner", "", "«PII:CPF:1»"); w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for CPF in chat, got %d (%s)", w.Code, w.Body.String())
	}
	// Unknown entity must stay fail-closed (403) even for root owner.
	if w := perform("acc-owner", "owner", "", "«PII:FONE:2»"); w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unknown_entity even for owner, got %d (%s)", w.Code, w.Body.String())
	}

	// Promoted "chat" -> "lead" token enforces leads:read and audits Lead + record ID.
	if w := perform("acc-owner", "", "marketing", "«PII:EMAIL:2»"); w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for marketing on promoted lead token, got %d (%s)", w.Code, w.Body.String())
	}
	if w := perform("acc-owner", "", "corretor", "«PII:EMAIL:2»"); w.Code != http.StatusOK {
		t.Fatalf("expected 200 for corretor on promoted lead token, got %d (%s)", w.Code, w.Body.String())
	}
	last := audited[len(audited)-1]
	if last.Action != "ai.pii.revealed" || last.EntityType != "Lead" || last.EntityID != "lead-promo" {
		t.Fatalf("expected Lead/lead-promo audit entry, got %+v", last)
	}
}
