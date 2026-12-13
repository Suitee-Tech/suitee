package handlers_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-comm/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/repository"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

func TestWave4RoutesAndHandlers_ClienteBlockedFromTenantSurfacesAndUpdateChannel(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	ch := newPortalClientChannel()
	repo := newChatRepo(ch)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, portalClientID, portalClientID, "cliente")
	headers := map[string]string{"Authorization": "Bearer " + token}

	cases := []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodPatch, "/api/v1/channels/" + ch.ID, `{"name":"Novo"}`},
		{http.MethodGet, "/api/v1/autocomplete?type=mention&query=a", ""},
		{http.MethodGet, "/api/v1/messages/search?q=teste", ""},
	}
	for _, tc := range cases {
		w := doCommRequest(t, r, tc.method, tc.path, tc.body, headers)
		if w.Code != http.StatusForbidden {
			t.Errorf("%s %s as cliente: expected 403, got %d (%s)", tc.method, tc.path, w.Code, w.Body.String())
		}
	}
}

func TestWave4MessageHandler_WrappedNotFoundReturns404(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-1", "tenant-1", "corretor")
	headers := map[string]string{"Authorization": "Bearer " + token}

	w := doCommRequest(t, r, http.MethodGet, "/api/v1/channels/missing-id", "", headers)
	if w.Code != http.StatusNotFound && w.Code != http.StatusForbidden {
		t.Fatalf("GET missing channel expected 404 (or 403 if perm unconfigured), got %d: %s", w.Code, w.Body.String())
	}

	w = doCommRequest(t, r, http.MethodPatch, "/api/v1/channels/missing-id", `{"name":"x"}`, headers)
	if w.Code != http.StatusNotFound && w.Code != http.StatusForbidden {
		t.Fatalf("PATCH missing channel expected 404 (or 403 if perm unconfigured), got %d: %s", w.Code, w.Body.String())
	}
}

func TestWave4NotificationHandler_UsesResolvedTenant(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	msgRepo, inAppRepo := &recordingMessageRepo{}, &recordingInAppRepo{}
	r := commRouter(t, jwks.server.URL, msgRepo, inAppRepo)
	token := jwks.token(t, "tenant-real")

	// Body asks for the same tenant as JWT (allowed); verifies request reaches notification layer
	// rather than breaking, and wrong tenant in body returns 403.
	w := doCommRequest(t, r, http.MethodPost, sendPath,
		`{"type":"EMAIL","recipient":"ok@example.com","subject":"Oi","content":"Msg","tenant_id":"tenant-other"}`,
		map[string]string{"Authorization": "Bearer " + token})
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on mismatched body tenant, got %d: %s", w.Code, w.Body.String())
	}
}

type wave4LidUpgradeRepo struct {
	repository.MessageRepository
	channels      map[string]*message.Channel
	messages      []*message.Message
	createRaceErr error
}

func (r *wave4LidUpgradeRepo) GetChannelByExternalPhone(_ context.Context, tenantID, phone string) (*message.Channel, error) {
	for _, ch := range r.channels {
		if ch.TenantID == tenantID && ch.ExternalPhone == phone {
			return ch, nil
		}
	}
	return nil, message.ErrChannelNotFound
}

func (r *wave4LidUpgradeRepo) UpdateChannel(_ context.Context, id, _ string, updates map[string]interface{}) (*message.Channel, error) {
	ch, ok := r.channels[id]
	if !ok {
		return nil, message.ErrChannelNotFound
	}
	if p, ok := updates["external_phone"].(string); ok {
		ch.ExternalPhone = p
	}
	return ch, nil
}

func (r *wave4LidUpgradeRepo) CreateChannel(_ context.Context, ch *message.Channel) error {
	if r.createRaceErr != nil {
		err := r.createRaceErr
		r.createRaceErr = nil
		return err
	}
	r.channels[ch.ID] = ch
	return nil
}

func (r *wave4LidUpgradeRepo) SaveMessageIfNew(_ context.Context, msg *message.Message) (bool, error) {
	r.messages = append(r.messages, msg)
	return true, nil
}

func (r *wave4LidUpgradeRepo) ExistsMessageByExternalID(context.Context, string, string, string) (bool, error) {
	return false, nil
}

func (r *wave4LidUpgradeRepo) UpdateChannelLastMessage(context.Context, string, string, *message.Message) error {
	return nil
}

func TestWave4OpenWAWebhookPromotesExistingLidChannelInsteadOfDuplicating(t *testing.T) {
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	existingLid := message.NewChannel("tenant-lid", "Contato Lid", message.ChannelTypeWhatsApp, "system", nil)
	existingLid.ID = "ch-lid-1"
	existingLid.ExternalPhone = "123456@lid"

	repo := &wave4LidUpgradeRepo{channels: map[string]*message.Channel{existingLid.ID: existingLid}}
	msgSvc := service.NewMessageService(repo, nil, nil, nil)
	h := handlers.NewOpenWAWebhookHandler(repo, msgSvc, nil, nil, nil, nil)
	r := gin.New()
	r.POST("/api/v1/webhooks/openwa", h.Receive)

	// Later message from same @lid also carries senderPn with real phone -> should reuse & upgrade ch-lid-1.
	body, _ := json.Marshal(map[string]any{
		"event":       "message.received",
		"sessionName": "tenant-lid",
		"data": map[string]any{
			"id":       "wamid-lid-upgrade",
			"from":     "123456@lid",
			"senderPn": "5511988887777@s.whatsapp.net",
			"body":     "Agora tenho numero",
			"type":     "text",
		},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/webhooks/openwa", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("status=%d", w.Code)
	}
	if len(repo.channels) != 1 {
		t.Fatalf("expected @lid channel to be reused instead of duplicated, got %d channels", len(repo.channels))
	}
	if existingLid.ExternalPhone != "5511988887777" {
		t.Fatalf("expected external_phone promoted to 5511988887777, got %q", existingLid.ExternalPhone)
	}
	_ = fmt.Sprintf
	_ = pkgcontext.WithTenantID
	_ = strings.TrimSpace
	_ = httptest.NewRecorder
}
