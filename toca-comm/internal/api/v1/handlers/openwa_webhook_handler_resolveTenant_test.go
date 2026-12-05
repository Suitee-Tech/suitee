package handlers

// T2 — Testes de resolveTenantID com sessionRepo mock.
// T6 — Testes de processSessionStatus wired (200 garantido, sem pânico).
//
// Rodamos no mesmo package `handlers` para acessar os tipos internos
// (openWAWebhookEvent, openWAMsgData) sem precisar exportá-los.

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/repository"
)

// ---------------------------------------------------------------------------
// mockSessionRepo — implementa repository.WhatsAppSessionRepository para testes.
// ---------------------------------------------------------------------------

type mockSessionRepo struct {
	// tenantsByUUID mapeia UUID do OpenWA → tenantID do sistema.
	tenantsByUUID map[string]string
}

// compile-time interface compliance check (padrão do projeto).
var _ repository.WhatsAppSessionRepository = (*mockSessionRepo)(nil)

func (m *mockSessionRepo) GetByTenantID(_ context.Context, _ string) (*message.WhatsAppSession, error) {
	return nil, repository.ErrWhatsAppSessionNotFound
}

func (m *mockSessionRepo) GetTenantIDBySessionUUID(_ context.Context, uuid string) (string, error) {
	if id, ok := m.tenantsByUUID[uuid]; ok {
		return id, nil
	}
	return "", repository.ErrWhatsAppSessionNotFound
}

func (m *mockSessionRepo) Upsert(_ context.Context, _ *message.WhatsAppSession) error {
	return nil
}

func (m *mockSessionRepo) Delete(_ context.Context, _ string) error {
	return nil
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

// newHandlerWithRepo cria um OpenWAWebhookHandler mínimo com o sessionRepo injetado.
func newHandlerWithRepo(repo repository.WhatsAppSessionRepository) *OpenWAWebhookHandler {
	return NewOpenWAWebhookHandler(nil, nil, nil, nil, nil, repo)
}

// statusRouter cria um router Gin de testes para eventos session.status.
func statusRouter(t *testing.T, repo repository.WhatsAppSessionRepository) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	h := newHandlerWithRepo(repo)
	r := gin.New()
	r.POST("/api/v1/webhooks/openwa", h.Receive)
	return r
}

// postEvent serializa o evento e faz POST sem assinatura (dev mode).
func postEvent(t *testing.T, r *gin.Engine, payload openWAWebhookEvent) *httptest.ResponseRecorder {
	t.Helper()
	body, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/webhooks/openwa", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

// ---------------------------------------------------------------------------
// T2 — resolveTenantID
// ---------------------------------------------------------------------------

// TestResolveTenantID_ViaSessionName — campo sessionName preenchido → usa diretamente.
func TestResolveTenantID_ViaSessionName(t *testing.T) {
	t.Parallel()
	h := newHandlerWithRepo(nil)
	event := openWAWebhookEvent{
		SessionID:   "some-uuid-123",
		SessionName: "tenant-abc",
	}
	got := h.resolveTenantID(context.Background(), event)
	if got != "tenant-abc" {
		t.Errorf("resolveTenantID = %q, want %q", got, "tenant-abc")
	}
}

// TestResolveTenantID_ViaSessionRepo — sessionName vazio, UUID no DB → resolve corretamente.
func TestResolveTenantID_ViaSessionRepo(t *testing.T) {
	t.Parallel()
	repo := &mockSessionRepo{
		tenantsByUUID: map[string]string{
			"b9336863-1111-2222-3333-444455556666": "tenant-from-db",
		},
	}
	h := newHandlerWithRepo(repo)
	event := openWAWebhookEvent{
		SessionID:   "b9336863-1111-2222-3333-444455556666",
		SessionName: "",
	}
	got := h.resolveTenantID(context.Background(), event)
	if got != "tenant-from-db" {
		t.Errorf("resolveTenantID = %q, want %q", got, "tenant-from-db")
	}
}

// TestResolveTenantID_UnknownUUID_ReturnsEmpty — UUID não mapeado → retorna "" (safe drop).
func TestResolveTenantID_UnknownUUID_ReturnsEmpty(t *testing.T) {
	t.Parallel()
	repo := &mockSessionRepo{tenantsByUUID: map[string]string{}}
	h := newHandlerWithRepo(repo)
	event := openWAWebhookEvent{
		SessionID:   "unknown-uuid-9999",
		SessionName: "",
	}
	got := h.resolveTenantID(context.Background(), event)
	if got != "" {
		t.Errorf("resolveTenantID = %q, want empty string (safe drop on unknown UUID)", got)
	}
}

// TestResolveTenantID_NilRepo_ReturnsEmpty — sem repo e sem sessionName → retorna "".
func TestResolveTenantID_NilRepo_ReturnsEmpty(t *testing.T) {
	t.Parallel()
	h := newHandlerWithRepo(nil)
	event := openWAWebhookEvent{
		SessionID:   "some-uuid",
		SessionName: "",
	}
	got := h.resolveTenantID(context.Background(), event)
	if got != "" {
		t.Errorf("resolveTenantID = %q, want empty string when repo is nil", got)
	}
}

// TestResolveTenantID_SessionRepoTakesPriorityOverSessionName — DB lookup prevalece sobre sessionName.
func TestResolveTenantID_SessionRepoTakesPriorityOverSessionName(t *testing.T) {
	t.Parallel()
	repo := &mockSessionRepo{
		tenantsByUUID: map[string]string{
			"uuid-xyz": "tenant-from-db",
		},
	}
	h := newHandlerWithRepo(repo)
	event := openWAWebhookEvent{
		SessionID:   "uuid-xyz",
		SessionName: "tenant-spoofed-name",
	}
	got := h.resolveTenantID(context.Background(), event)
	if got != "tenant-from-db" {
		t.Errorf("resolveTenantID = %q, want DB mapping %q", got, "tenant-from-db")
	}
}

// TestResolveTenantID_UnknownUUIDIgnoresSpoofedSessionName — UUID desconhecido descarta mesmo com sessionName.
func TestResolveTenantID_UnknownUUIDIgnoresSpoofedSessionName(t *testing.T) {
	t.Parallel()
	repo := &mockSessionRepo{tenantsByUUID: map[string]string{}}
	h := newHandlerWithRepo(repo)
	event := openWAWebhookEvent{
		SessionID:   "unknown-uuid",
		SessionName: "tenant-spoofed-name",
	}
	got := h.resolveTenantID(context.Background(), event)
	if got != "" {
		t.Errorf("resolveTenantID = %q, want empty string for unknown UUID", got)
	}
}

// ---------------------------------------------------------------------------
// T6 — processSessionStatus + UpdateSessionStatus wired
// ---------------------------------------------------------------------------

// TestProcessSessionStatus_KnownTenant — evento session.status com tenant resolvido.
// Verifica: status 200 e ausência de pânico no fluxo completo.
// openWASvc é nil (degradação silenciosa): apenas broadcast WebSocket é omitido;
// o handler deve retornar 200 sem erro.
// Nota: t.Setenv é incompatível com t.Parallel — rodamos sequencialmente.
func TestProcessSessionStatus_KnownTenant(t *testing.T) {
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	repo := &mockSessionRepo{
		tenantsByUUID: map[string]string{
			"session-uuid-t6": "tenant-t6",
		},
	}
	r := statusRouter(t, repo)

	payload := openWAWebhookEvent{
		Event:     "session.status",
		SessionID: "session-uuid-t6",
		Data: openWAMsgData{
			Extra: map[string]interface{}{
				"status": "CONNECTED",
			},
		},
	}
	w := postEvent(t, r, payload)
	if w.Code != http.StatusOK {
		t.Errorf("processSessionStatus KnownTenant: expected 200, got %d — body: %s",
			w.Code, w.Body.String())
	}
}

// TestProcessSessionStatus_UnknownTenant — UUID desconhecido → evento descartado mas 200.
func TestProcessSessionStatus_UnknownTenant(t *testing.T) {
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	repo := &mockSessionRepo{tenantsByUUID: map[string]string{}}
	r := statusRouter(t, repo)

	payload := openWAWebhookEvent{
		Event:     "session.status",
		SessionID: "unknown-session-uuid",
		Data: openWAMsgData{
			Extra: map[string]interface{}{
				"status": "DISCONNECTED",
			},
		},
	}
	w := postEvent(t, r, payload)
	if w.Code != http.StatusOK {
		t.Errorf("processSessionStatus UnknownTenant: expected 200, got %d", w.Code)
	}
}

// TestProcessSessionStatus_NoStatus — evento sem campo status → sem pânico, 200.
func TestProcessSessionStatus_NoStatus(t *testing.T) {
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	repo := &mockSessionRepo{
		tenantsByUUID: map[string]string{
			"sess-no-status": "tenant-t6b",
		},
	}
	r := statusRouter(t, repo)

	payload := openWAWebhookEvent{
		Event:     "session.status",
		SessionID: "sess-no-status",
		Data:      openWAMsgData{Extra: nil}, // sem campo "status"
	}
	w := postEvent(t, r, payload)
	if w.Code != http.StatusOK {
		t.Errorf("processSessionStatus NoStatus: expected 200, got %d", w.Code)
	}
}
