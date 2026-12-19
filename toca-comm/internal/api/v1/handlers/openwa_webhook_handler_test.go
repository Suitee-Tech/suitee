package handlers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/repository"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// openwaTestRouter monta um router mínimo para testes do webhook OpenWA.
// Passa nil para repo, msgService e leadService — exercita apenas a
// camada de autenticação/parsing do handler (antes do processamento).
func openwaTestRouter(t *testing.T) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	handler := NewOpenWAWebhookHandler(nil, nil, nil, nil, nil, nil)
	r := gin.New()
	r.POST("/api/v1/webhooks/openwa", handler.Receive)
	return r
}

func signOpenWAPayload(secret string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func postToOpenWAWebhook(t *testing.T, r *gin.Engine, secret string, payload any) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(payload)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/webhooks/openwa", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if secret != "" {
		req.Header.Set("X-OpenWA-Signature", signOpenWAPayload(secret, body))
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

// TestOpenWAWebhook_AlwaysReturns200 garante que o handler NUNCA devolve
// non-200 (evitar retry loop do OpenWA).
func TestOpenWAWebhook_AlwaysReturns200(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	cases := []struct {
		name    string
		payload any
	}{
		{"unknown event", map[string]any{"event": "session.connected", "sessionId": "t1", "data": map[string]any{}}},
		{"empty payload", map[string]any{}},
		{"message.received no session", openWAWebhookEvent{Event: "message.received", SessionID: "", Data: openWAMsgData{From: "55119@s.whatsapp.net", Body: "hi", Type: "text"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := postToOpenWAWebhook(t, r, "", tc.payload)
			if w.Code != http.StatusOK {
				t.Errorf("%s: expected 200, got %d", tc.name, w.Code)
			}
		})
	}
}

// TestOpenWAWebhook_SignatureMismatch — assinatura errada → 200 drop silencioso.
func TestOpenWAWebhook_SignatureMismatch(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "correct-secret")

	body, _ := json.Marshal(openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-abc",
		Data:      openWAMsgData{ID: "m1", From: "5511999990000@s.whatsapp.net", Body: "Olá", Type: "text"},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/webhooks/openwa", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-OpenWA-Signature", "sha256=invalidsig")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200 on sig mismatch, got %d", w.Code)
	}
}

// TestOpenWAWebhook_ValidSignature_DevMode — sem secret em dev, aceita e processa.
func TestOpenWAWebhook_ValidSignature_DevMode(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "") // dev mode
	t.Setenv("APP_ENV", "development")

	payload := openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-xyz",
		Data:      openWAMsgData{ID: "m2", From: "5511888880000@s.whatsapp.net", Body: "Interesse no imóvel", Type: "text"},
	}
	// handler tenta processInboundMessage mas repo é nil → retorna erro (absorvido)
	// O importante é: status = 200 sempre.
	w := postToOpenWAWebhook(t, r, "", payload)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}
}

// TestOpenWAWebhook_ValidSignature_WithSecret — assinatura correta → processa.
func TestOpenWAWebhook_ValidSignature_WithSecret(t *testing.T) {
	r := openwaTestRouter(t)
	secret := "my-webhook-secret"
	t.Setenv("OPENWA_WEBHOOK_SECRET", secret)

	payload := openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-sig",
		Data:      openWAMsgData{ID: "m3", From: "5511777770000@s.whatsapp.net", Body: "Olá", Type: "text"},
	}
	w := postToOpenWAWebhook(t, r, secret, payload)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}
}

// TestOpenWAWebhook_MediaMessage — mídia sem body usa placeholder.
func TestOpenWAWebhook_MediaMessage(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	payload := openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-media",
		Data:      openWAMsgData{ID: "img-1", From: "5511666660000@s.whatsapp.net", Body: "", Type: "image", HasMedia: true},
	}
	w := postToOpenWAWebhook(t, r, "", payload)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}
}

type webhookFakeRepo struct {
	repository.MessageRepository
	channels []*message.Channel
	messages []*message.Message
}

func (r *webhookFakeRepo) GetChannelByExternalPhone(_ context.Context, tenantID, phone string) (*message.Channel, error) {
	for _, ch := range r.channels {
		if ch.TenantID == tenantID && ch.Type == message.ChannelTypeWhatsApp && ch.ExternalPhone == phone {
			return ch, nil
		}
	}
	return nil, message.ErrChannelNotFound
}

func (r *webhookFakeRepo) CreateChannel(_ context.Context, c *message.Channel) error {
	r.channels = append(r.channels, c)
	return nil
}

func (r *webhookFakeRepo) UpdateChannel(_ context.Context, id, tenantID string, updates map[string]interface{}) (*message.Channel, error) {
	for _, ch := range r.channels {
		if ch.ID == id && ch.TenantID == tenantID {
			if name, ok := updates["name"].(string); ok {
				ch.Name = name
			}
			return ch, nil
		}
	}
	return nil, message.ErrChannelNotFound
}

func (r *webhookFakeRepo) UpdateChannelParticipants(_ context.Context, channelID, tenantID string, participants []string) error {
	for _, ch := range r.channels {
		if ch.ID == channelID && ch.TenantID == tenantID {
			ch.Participants = append([]string(nil), participants...)
		}
	}
	return nil
}

func (r *webhookFakeRepo) UpdateChannelLastMessage(context.Context, string, string, *message.Message) error {
	return nil
}

func (r *webhookFakeRepo) ExistsMessageByExternalID(_ context.Context, tenantID, channelID, externalID string) (bool, error) {
	for _, m := range r.messages {
		if m.TenantID == tenantID && m.ChannelID == channelID && m.ExternalID == externalID {
			return true, nil
		}
	}
	return false, nil
}

func (r *webhookFakeRepo) SaveMessageIfNew(_ context.Context, msg *message.Message) (bool, error) {
	if msg.ExternalID != "" {
		exists, _ := r.ExistsMessageByExternalID(context.Background(), msg.TenantID, msg.ChannelID, msg.ExternalID)
		if exists {
			return false, nil
		}
	}
	r.messages = append(r.messages, msg)
	return true, nil
}

func (r *webhookFakeRepo) SaveMessage(_ context.Context, msg *message.Message) error {
	r.messages = append(r.messages, msg)
	return nil
}

func (r *webhookFakeRepo) UpdateMessageExternalID(_ context.Context, id, tenantID, externalID string) error {
	for _, m := range r.messages {
		if m.ID == id && m.TenantID == tenantID && m.ExternalID == "" {
			m.ExternalID = externalID
		}
	}
	return nil
}

func (r *webhookFakeRepo) FindRecentOutboundWithoutExternalID(_ context.Context, tenantID, channelID, content string, since time.Time) (string, error) {
	for i := len(r.messages) - 1; i >= 0; i-- {
		m := r.messages[i]
		if m.TenantID == tenantID &&
			m.ChannelID == channelID &&
			m.ExternalID == "" &&
			m.SenderID != "openwa:self" &&
			len(m.SenderID) > 0 &&
			(len(m.SenderID) < 7 || m.SenderID[:7] != "openwa:") &&
			!m.SentAt.Before(since) &&
			m.Content == content {
			return m.ID, nil
		}
	}
	return "", nil
}

type webhookFakeSessionRepo struct {
	upserted []*message.WhatsAppSession
}

func (s *webhookFakeSessionRepo) GetByTenantID(_ context.Context, tenantID string) (*message.WhatsAppSession, error) {
	for _, u := range s.upserted {
		if u.TenantID == tenantID {
			return u, nil
		}
	}
	return nil, repository.ErrWhatsAppSessionNotFound
}

func (s *webhookFakeSessionRepo) GetTenantIDBySessionUUID(_ context.Context, sessionUUID string) (string, error) {
	if sessionUUID == "sess-uuid-1" {
		return "tenant-wh-2", nil
	}
	return "", repository.ErrWhatsAppSessionNotFound
}

func (s *webhookFakeSessionRepo) Upsert(_ context.Context, sess *message.WhatsAppSession) error {
	s.upserted = append(s.upserted, sess)
	return nil
}

func (s *webhookFakeSessionRepo) Delete(context.Context, string) error { return nil }

type webhookMemoryStorage struct {
	storage.Service
	uploads []string
}

func (s *webhookMemoryStorage) Upload(_ context.Context, bucket, filename, _ string, _ io.Reader) (string, error) {
	s.uploads = append(s.uploads, bucket+"/"+filename)
	return "https://storage.local/" + filename, nil
}

func TestOpenWAWebhook_Lote2_CanonicalStatus_Dedup_JIDs_PushName_Media(t *testing.T) {
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	// Mock OpenWA para resolver @lid -> telefone real quando solicitado.
	openwaSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/sessions":
			_, _ = w.Write([]byte(`[{"id":"sess-uuid-1","name":"tenant-wh-2","status":"ready"}]`))
		case "/api/sessions/sess-uuid-1/contacts/9988776655@lid/phone":
			_, _ = w.Write([]byte(`{"contactId":"9988776655@lid","phone":"5511977778888"}`))
		case "/api/sessions/sess-uuid-1/contacts/unmapped@lid/phone":
			_, _ = w.Write([]byte(`{"contactId":"unmapped@lid","phone":null}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer openwaSrv.Close()

	owaClient, err := clients.NewOpenWAClient(clients.OpenWAConfig{APIKey: "k", BaseURL: openwaSrv.URL, Timeout: 5 * time.Second})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}
	sessRepo := &webhookFakeSessionRepo{}
	owaSvc := service.NewOpenWAService(service.OpenWAServiceConfig{Client: owaClient, SessionRepo: sessRepo})

	msgRepo := &webhookFakeRepo{}
	memStorage := &webhookMemoryStorage{}
	msgSvc := service.NewMessageService(msgRepo, nil, memStorage, nil)

	// Mock CRM para detectar qualquer chamada indevida com @lid, grupo ou broadcast.
	var crmPhones []string
	crmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/api/v1/crm/internal/leads" && r.Method == http.MethodGet {
			_, _ = w.Write([]byte(`{"data":[]}`))
			return
		}
		if r.URL.Path == "/api/v1/crm/internal/leads" && r.Method == http.MethodPost {
			var body struct {
				Phone string `json:"phone"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			crmPhones = append(crmPhones, body.Phone)
			_, _ = w.Write([]byte(`{"data":{"id":"lead-created-1","name":"Contato via WhatsApp","phone":"` + body.Phone + `"}}`))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer crmSrv.Close()
	t.Setenv("CRM_SERVICE_URL", crmSrv.URL)
	t.Setenv("INTERNAL_API_KEY", "test-internal")
	crmCl := clients.NewCrmClient()
	leadSvc := service.NewOpenWALeadService(crmCl)

	h := NewOpenWAWebhookHandler(msgRepo, msgSvc, leadSvc, crmCl, nil, sessRepo).WithOpenWAService(owaSvc)
	r := gin.New()
	r.POST("/api/v1/webhooks/openwa", h.Receive)

	// 1. session.status com raw "ready" deve canonicalizar para CONNECTED e preencher ConnectedAt.
	if w := postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "session.status",
		"sessionId": "sess-uuid-1",
		"data":      map[string]any{"status": "ready"},
	}); w.Code != http.StatusOK {
		t.Fatalf("status=%d", w.Code)
	}
	if len(sessRepo.upserted) != 1 || sessRepo.upserted[0].Status != "CONNECTED" || sessRepo.upserted[0].ConnectedAt == nil {
		t.Fatalf("expected canonical CONNECTED with ConnectedAt, got %+v", sessRepo.upserted)
	}

	// 2. session.authenticated persiste phone e pushName.
	if w := postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "session.authenticated",
		"sessionId": "sess-uuid-1",
		"data":      map[string]any{"phone": "5511999990000", "pushName": "Imobiliária Modelo"},
	}); w.Code != http.StatusOK {
		t.Fatalf("status=%d", w.Code)
	}
	lastSess := sessRepo.upserted[len(sessRepo.upserted)-1]
	if lastSess.Status != "CONNECTED" || lastSess.Phone != "5511999990000" || lastSess.PushName != "Imobiliária Modelo" {
		t.Fatalf("expected phone & pushName persisted on session.authenticated, got %+v", lastSess)
	}

	// 3. @g.us, @newsletter e @broadcast devem ser ignorados sem criar canal/lead/mensagem.
	for _, from := range []string{"120363@g.us", "news@newsletter", "status@broadcast"} {
		_ = postToOpenWAWebhook(t, r, "", map[string]any{
			"event":     "message.received",
			"sessionId": "sess-uuid-1",
			"data":      map[string]any{"id": "ignored-" + from, "from": from, "body": "oi", "type": "text"},
		})
	}
	if len(msgRepo.channels) != 0 || len(msgRepo.messages) != 0 {
		t.Fatalf("non-direct JIDs must not create channels/messages: ch=%d msg=%d", len(msgRepo.channels), len(msgRepo.messages))
	}

	// 4. Mensagem com contact.pushName + mídia inline (PDF sem body) + retry idempotente (dedup).
	pdfB64 := base64.StdEncoding.EncodeToString([]byte("%PDF-1.4\n%%EOF"))
	inboundPayload := map[string]any{
		"event":     "message.received",
		"sessionId": "sess-uuid-1",
		"data": map[string]any{
			"id":       "wamid-dedup-1",
			"from":     "5511911112222@c.us",
			"body":     "",
			"type":     "document",
			"hasMedia": true,
			"contact":  map[string]any{"pushName": "Carlos Baileys"},
			"media": map[string]any{
				"mimetype": "application/pdf",
				"filename": "ficha.pdf",
				"data":     pdfB64,
			},
		},
	}
	_ = postToOpenWAWebhook(t, r, "", inboundPayload)
	_ = postToOpenWAWebhook(t, r, "", inboundPayload) // retry duplicado
	if len(msgRepo.messages) != 1 {
		t.Fatalf("expected exact 1 message after retry dedup, got %d", len(msgRepo.messages))
	}
	if len(memStorage.uploads) != 1 {
		t.Fatalf("expected exact 1 storage upload after retry dedup, got %d", len(memStorage.uploads))
	}
	if msgRepo.messages[0].SenderName != "Carlos Baileys" || len(msgRepo.messages[0].Attachments) != 1 || msgRepo.messages[0].ContentType != "file" {
		t.Fatalf("unexpected inbound message enrichment/media: %+v", msgRepo.messages[0])
	}

	// 5. @lid resolvido cria lead com telefone MSISDN real; @lid sem telefone NÃO chama CRM CreateLead.
	_ = postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "message.received",
		"sessionId": "sess-uuid-1",
		"data":      map[string]any{"id": "wamid-lid-ok", "from": "9988776655@lid", "body": "Oi @lid", "type": "text"},
	})
	_ = postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "message.received",
		"sessionId": "sess-uuid-1",
		"data":      map[string]any{"id": "wamid-lid-unmapped", "from": "unmapped@lid", "body": "Privado", "type": "text"},
	})
	for _, p := range crmPhones {
		if p == "unmapped@lid" || p == "9988776655@lid" {
			t.Fatalf("CRM recebeu @lid bruto em vez de telefone: %v", crmPhones)
		}
	}
	foundResolved := false
	for _, p := range crmPhones {
		if p == "5511977778888" {
			foundResolved = true
		}
	}
	if !foundResolved {
		t.Fatalf("expected resolved @lid phone 5511977778888 in CRM calls, got %v", crmPhones)
	}
}

func TestOpenWAWebhook_OutboundSyncAndDedup_AndBusinessContact(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	var lastCreate clients.CreateLeadRequest
	crmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.Method {
		case http.MethodGet:
			w.WriteHeader(http.StatusNotFound)
		case http.MethodPost:
			_ = json.NewDecoder(r.Body).Decode(&lastCreate)
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.LeadDTO{
					ID:          "lead-empresa",
					Name:        lastCreate.Name,
					CompanyName: lastCreate.CompanyName,
					Phone:       "+" + lastCreate.Phone,
					Source:      lastCreate.Source,
				},
			})
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	t.Cleanup(crmSrv.Close)

	t.Setenv("CRM_SERVICE_URL", crmSrv.URL)
	t.Setenv("INTERNAL_API_KEY", "test-key")
	crmCl := clients.NewCrmClient()

	msgRepo := &webhookFakeRepo{}
	sessRepo := &webhookFakeSessionRepo{}
	leadSvc := service.NewOpenWALeadService(crmCl)
	h := NewOpenWAWebhookHandler(msgRepo, nil, leadSvc, crmCl, nil, sessRepo)
	r := gin.New()
	r.POST("/api/v1/webhooks/openwa", h.Receive)

	// 1. Inbound de conta comercial verificada via contacts[] cria lead "Empresa Exemplo".
	_ = postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "message.received",
		"sessionId": "sess-uuid-1",
		"data": map[string]any{
			"id":     "wamid-empresa-in",
			"from":   "5511900000002@c.us",
			"body":   "Olá! Benefício disponível.",
			"type":   "text",
			"fromMe": false,
			"contacts": []map[string]any{
				{
					"verifiedName": "Empresa Exemplo",
					"isBusiness":   true,
				},
			},
		},
	})
	if lastCreate.Name != "Empresa Exemplo" || lastCreate.CompanyName != "Empresa Exemplo" || lastCreate.Source != "WHATSAPP" {
		t.Fatalf("expected verified business lead Empresa Exemplo, got %+v", lastCreate)
	}
	if len(msgRepo.channels) != 1 || msgRepo.channels[0].Name != "Empresa Exemplo" {
		t.Fatalf("expected channel named Empresa Exemplo, got %+v", msgRepo.channels)
	}
	ch := msgRepo.channels[0]

	// 2. Mensagem enviada pelo painel (ainda sem external_id) é deduplicada ao chegar eco message.sent.
	panelMsg := message.NewMessage(ch.ID, "tenant-wh-2", "user-operator-1", "Operador", "Oi Empresa")
	panelMsg.SentAt = time.Now()
	msgRepo.messages = append(msgRepo.messages, panelMsg)

	_ = postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "message.sent",
		"sessionId": "sess-uuid-1",
		"data": map[string]any{
			"id":     "wamid-panel-echo",
			"to":     "5511900000002@c.us",
			"body":   "Oi Empresa",
			"type":   "text",
			"fromMe": true,
		},
	})
	if len(msgRepo.messages) != 2 {
		t.Fatalf("expected panel echo deduplicated (2 msgs total), got %d", len(msgRepo.messages))
	}
	if panelMsg.ExternalID != "wamid-panel-echo" {
		t.Fatalf("expected matched panel message to bind external_id, got %q", panelMsg.ExternalID)
	}

	// Retry do mesmo eco message.sent continua deduplicado por external_id.
	_ = postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "message.sent",
		"sessionId": "sess-uuid-1",
		"data": map[string]any{
			"id":     "wamid-panel-echo",
			"to":     "5511900000002@c.us",
			"body":   "Oi Empresa",
			"type":   "text",
			"fromMe": true,
		},
	})
	if len(msgRepo.messages) != 2 {
		t.Fatalf("expected retry echo ignored (2 msgs total), got %d", len(msgRepo.messages))
	}

	// 3. Mensagem "Oi" enviada diretamente pelo aparelho WhatsApp é espelhada como openwa:self.
	_ = postToOpenWAWebhook(t, r, "", map[string]any{
		"event":     "message.sent",
		"sessionId": "sess-uuid-1",
		"data": map[string]any{
			"id":       "wamid-phone-oi",
			"to":       "5511900000002@c.us",
			"body":     "Oi",
			"type":     "text",
			"fromMe":   true,
			"pushName": "Nome da Imobiliária",
		},
	})
	if len(msgRepo.messages) != 3 {
		t.Fatalf("expected phone-sent message mirrored (3 msgs total), got %d", len(msgRepo.messages))
	}
	mirrored := msgRepo.messages[2]
	if mirrored.SenderID != "openwa:self" || mirrored.SenderName != "WhatsApp (aparelho)" || mirrored.Content != "Oi" || mirrored.ExternalID != "wamid-phone-oi" {
		t.Fatalf("unexpected mirrored message: %+v", mirrored)
	}
}

type concurrentWebhookFakeRepo struct {
	repository.MessageRepository
	mu       sync.Mutex
	channels []*message.Channel
	messages []*message.Message
}

func (r *concurrentWebhookFakeRepo) GetChannelByExternalPhone(_ context.Context, tenantID, phone string) (*message.Channel, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, ch := range r.channels {
		if ch.TenantID == tenantID && ch.Type == message.ChannelTypeWhatsApp && ch.ExternalPhone == phone {
			cp := *ch
			return &cp, nil
		}
	}
	return nil, message.ErrChannelNotFound
}

func (r *concurrentWebhookFakeRepo) CreateChannel(_ context.Context, c *message.Channel) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cp := *c
	r.channels = append(r.channels, &cp)
	return nil
}

func (r *concurrentWebhookFakeRepo) UpdateChannel(_ context.Context, id, tenantID string, updates map[string]interface{}) (*message.Channel, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, ch := range r.channels {
		if ch.ID == id && ch.TenantID == tenantID {
			if name, ok := updates["name"].(string); ok {
				ch.Name = name
			}
			cp := *ch
			return &cp, nil
		}
	}
	return nil, message.ErrChannelNotFound
}

func (r *concurrentWebhookFakeRepo) UpdateChannelLastMessage(context.Context, string, string, *message.Message) error {
	return nil
}

func (r *concurrentWebhookFakeRepo) ExistsMessageByExternalID(_ context.Context, tenantID, channelID, externalID string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, m := range r.messages {
		if m.TenantID == tenantID && m.ChannelID == channelID && m.ExternalID == externalID {
			return true, nil
		}
	}
	return false, nil
}

func (r *concurrentWebhookFakeRepo) SaveMessageIfNew(_ context.Context, msg *message.Message) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, m := range r.messages {
		if m.TenantID == msg.TenantID && m.ChannelID == msg.ChannelID && m.ExternalID == msg.ExternalID && msg.ExternalID != "" {
			return false, nil
		}
	}
	r.messages = append(r.messages, msg)
	return true, nil
}

func TestOpenWAWebhook_ConcurrentInboundSameContact_CreatesSingleLeadAndChannel(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	var crmMu sync.Mutex
	createCount := 0
	var stored *clients.LeadDTO
	crmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		crmMu.Lock()
		defer crmMu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch r.Method {
		case http.MethodGet:
			if stored != nil {
				_ = json.NewEncoder(w).Encode(map[string]any{"data": []clients.LeadDTO{*stored}})
				return
			}
			w.WriteHeader(http.StatusNotFound)
		case http.MethodPost:
			createCount++
			var req clients.CreateLeadRequest
			_ = json.NewDecoder(r.Body).Decode(&req)
			created := clients.LeadDTO{ID: "lead-exemplo", Name: req.Name, Phone: "+5511900000001", Source: req.Source}
			stored = &created
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"data": created})
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	t.Cleanup(crmSrv.Close)

	t.Setenv("CRM_SERVICE_URL", crmSrv.URL)
	t.Setenv("INTERNAL_API_KEY", "test-key")
	crmCl := clients.NewCrmClient()

	msgRepo := &concurrentWebhookFakeRepo{}
	sessRepo := &webhookFakeSessionRepo{}
	leadSvc := service.NewOpenWALeadService(crmCl)
	h := NewOpenWAWebhookHandler(msgRepo, nil, leadSvc, crmCl, nil, sessRepo)
	r := gin.New()
	r.POST("/api/v1/webhooks/openwa", h.Receive)

	const n = 8
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		i := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_ = postToOpenWAWebhook(t, r, "", map[string]any{
				"event":     "message.received",
				"sessionId": "sess-uuid-1",
				"data": map[string]any{
					"id":       "wamid-burst-" + string(rune('a'+i)),
					"from":     "5511900000001@c.us",
					"body":     "Mensagem " + string(rune('1'+i)),
					"type":     "text",
					"fromMe":   false,
					"pushName": "Contato Exemplo",
				},
			})
		}()
	}
	close(start)
	wg.Wait()

	crmMu.Lock()
	gotCreates := createCount
	crmMu.Unlock()
	if gotCreates != 1 {
		t.Fatalf("expected exactly 1 CRM lead created on concurrent burst, got %d", gotCreates)
	}
	msgRepo.mu.Lock()
	gotChannels := len(msgRepo.channels)
	gotMessages := len(msgRepo.messages)
	msgRepo.mu.Unlock()
	if gotChannels != 1 {
		t.Fatalf("expected exactly 1 channel, got %d", gotChannels)
	}
	if gotMessages != n {
		t.Fatalf("expected all %d messages preserved, got %d", n, gotMessages)
	}
}
