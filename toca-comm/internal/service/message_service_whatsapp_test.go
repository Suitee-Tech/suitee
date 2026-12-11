package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type waFullRepo struct {
	*fullFakeRepo
	updatedParticipants [][]string
	deliveryUpdates     []string
}

func newWaFullRepo() *waFullRepo {
	return &waFullRepo{fullFakeRepo: newFullFakeRepo()}
}

func (r *waFullRepo) GetChannelByExternalPhone(_ context.Context, tenantID, phone string) (*message.Channel, error) {
	for _, ch := range r.channels {
		if ch.TenantID == tenantID && ch.Type == message.ChannelTypeWhatsApp && ch.ExternalPhone == phone {
			return ch, nil
		}
	}
	return nil, message.ErrChannelNotFound
}

func (r *waFullRepo) UpdateChannelParticipants(_ context.Context, channelID, tenantID string, participants []string) error {
	cp := append([]string(nil), participants...)
	r.updatedParticipants = append(r.updatedParticipants, cp)
	if ch, ok := r.channels[channelID]; ok && ch.TenantID == tenantID {
		ch.Participants = cp
	}
	return nil
}

func (r *waFullRepo) UpdateMessageDelivery(_ context.Context, id, _, status, deliveryError string) error {
	r.deliveryUpdates = append(r.deliveryUpdates, id+"|"+status+"|"+deliveryError)
	return nil
}

type fakeDownloadStorage struct {
	storage.Service
	files map[string]struct {
		contentType string
		data        []byte
	}
}

func (s *fakeDownloadStorage) Upload(_ context.Context, bucket, filename, contentType string, content io.Reader) (string, error) {
	if s.files == nil {
		s.files = map[string]struct {
			contentType string
			data        []byte
		}{}
	}
	b, _ := io.ReadAll(content)
	s.files[bucket+"/"+filename] = struct {
		contentType string
		data        []byte
	}{contentType: contentType, data: b}
	return "https://storage.local/" + filename, nil
}

func (s *fakeDownloadStorage) Download(_ context.Context, bucket, filename string) (io.ReadCloser, string, int64, error) {
	entry, ok := s.files[bucket+"/"+filename]
	if !ok {
		return nil, "", 0, errors.New("not found")
	}
	return io.NopCloser(bytes.NewReader(entry.data)), entry.contentType, int64(len(entry.data)), nil
}

func TestMessageService_CreateChannelWithOptions_WhatsApp(t *testing.T) {
	repo := newWaFullRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	ctx := pkgcontext.WithFunctionalRole(msgTenantCtx("tenant-wa", "op-1"), "admin")

	ch, err := svc.CreateChannelWithOptions(ctx, CreateChannelInput{
		Name:          "Cliente WA",
		Type:          message.ChannelTypeWhatsApp,
		ExternalPhone: "+55 (11) 99988-7766",
	})
	require.NoError(t, err)
	assert.Equal(t, message.ChannelTypeWhatsApp, ch.Type)
	assert.Equal(t, "openwa", ch.ExternalProvider)
	assert.Equal(t, "tenant-wa", ch.ExternalSessionID)
	assert.Equal(t, "5511999887766", ch.ExternalPhone)
	assert.Contains(t, ch.Participants, "op-1")

	// Segunda chamada com o mesmo número deve reutilizar o canal existente sem duplicar.
	ctx2 := pkgcontext.WithFunctionalRole(msgTenantCtx("tenant-wa", "op-2"), "gestor")
	reused, err := svc.CreateChannelWithOptions(ctx2, CreateChannelInput{
		Name:          "Outro Nome",
		Type:          message.ChannelTypeWhatsApp,
		ExternalPhone: "5511999887766",
	})
	require.NoError(t, err)
	assert.Equal(t, ch.ID, reused.ID)
	assert.Contains(t, reused.Participants, "op-2")

	// Telefone inválido retorna ErrInvalidChannelInput.
	_, err = svc.CreateChannelWithOptions(ctx, CreateChannelInput{
		Name:          "Curto",
		Type:          message.ChannelTypeWhatsApp,
		ExternalPhone: "12345",
	})
	assert.ErrorIs(t, err, message.ErrInvalidChannelInput)

	// Portal cliente é bloqueado.
	clientCtx := pkgcontext.WithFunctionalRole(msgTenantCtx("tenant-wa", "cli-1"), "cliente")
	_, err = svc.CreateChannelWithOptions(clientCtx, CreateChannelInput{
		Name:          "Invasor",
		Type:          message.ChannelTypeWhatsApp,
		ExternalPhone: "5511999887766",
	})
	assert.ErrorIs(t, err, message.ErrForbidden)
}

func TestMessageService_SendMessage_WhatsAppAttachmentsAndAutoJoin(t *testing.T) {
	type capturedReq struct {
		path string
		body map[string]any
	}
	var mu sync.Mutex
	var reqs []capturedReq

	const sessUUID = "uuid-sess-wa"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/sessions":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"` + sessUUID + `","name":"tenant-wa","status":"ready"}]`))
		case "/api/sessions/" + sessUUID + "/messages/send-image",
			"/api/sessions/" + sessUUID + "/messages/send-document",
			"/api/sessions/" + sessUUID + "/messages/send-text",
			"/api/sessions/" + sessUUID + "/messages/send-audio":
			raw, _ := io.ReadAll(r.Body)
			var parsed map[string]any
			_ = json.Unmarshal(raw, &parsed)
			mu.Lock()
			reqs = append(reqs, capturedReq{path: r.URL.Path, body: parsed})
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"messageId":"wamid-123","timestamp":1700000000}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, err := clients.NewOpenWAClient(clients.OpenWAConfig{
		APIKey:  "test-key",
		BaseURL: srv.URL,
		Timeout: 5 * time.Second,
	})
	require.NoError(t, err)
	openWASvc := NewOpenWAService(OpenWAServiceConfig{Client: client})

	st := &fakeDownloadStorage{}
	_, _ = st.Upload(context.Background(), "toca-message-attachments", "tenant-wa/ch-wa/img1.png", "image/png", bytes.NewReader([]byte("PNGDATA")))
	_, _ = st.Upload(context.Background(), "toca-message-attachments", "tenant-wa/ch-wa/doc1.pdf", "application/pdf", bytes.NewReader([]byte("PDFDATA")))

	repo := newWaFullRepo()
	ch := &message.Channel{
		ID:                "ch-wa",
		TenantID:          "tenant-wa",
		Name:              "Lead WA",
		Type:              message.ChannelTypeWhatsApp,
		Status:            message.ChannelStatusOpen,
		Participants:      []string{}, // fila não atribuída
		ExternalProvider:  "openwa",
		ExternalSessionID: "tenant-wa",
		ExternalPhone:     "5511999887766",
	}
	repo.seed(ch)

	svc := NewMessageService(repo, nil, st, nil)
	svc.WithOpenWA(openWASvc)

	ctx := pkgcontext.WithFunctionalRole(msgTenantCtx("tenant-wa", "corretor-1"), "corretor")
	ctx = context.WithValue(ctx, CtxAttachments, []message.Attachment{
		{ID: "img1.png", Name: "foto.png", Type: "image/png", Size: 7},
		{ID: "doc1.pdf", Name: "proposta.pdf", Type: "application/pdf", Size: 7},
	})

	msg, err := svc.SendMessage(ctx, "ch-wa", "Segue documentação")
	require.NoError(t, err)
	require.NotNil(t, msg)

	// Operador que respondeu passa a integrar ch.Participants.
	assert.Contains(t, ch.Participants, "corretor-1")
	require.NotEmpty(t, repo.updatedParticipants)

	mu.Lock()
	defer mu.Unlock()
	require.Len(t, reqs, 2)
	assert.Equal(t, "/api/sessions/"+sessUUID+"/messages/send-image", reqs[0].path)
	assert.Equal(t, "5511999887766@c.us", reqs[0].body["chatId"])
	assert.Equal(t, base64.StdEncoding.EncodeToString([]byte("PNGDATA")), reqs[0].body["base64"])
	assert.Equal(t, "Segue documentação", reqs[0].body["caption"])
	assert.Equal(t, "foto.png", reqs[0].body["filename"])

	assert.Equal(t, "/api/sessions/"+sessUUID+"/messages/send-document", reqs[1].path)
	assert.Equal(t, base64.StdEncoding.EncodeToString([]byte("PDFDATA")), reqs[1].body["base64"])
	assert.Nil(t, reqs[1].body["caption"])
}

type recordingWhatsAppDispatcher struct {
	mu      sync.Mutex
	calls   []string // "userID|fallbackPhone|subject|body"
	directs []string
}

func (r *recordingWhatsAppDispatcher) DispatchWhatsApp(_ context.Context, _, userID, subject, body string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls = append(r.calls, userID+"||"+subject+"|"+body)
	return nil
}

func (r *recordingWhatsAppDispatcher) DispatchWhatsAppWithPhone(_ context.Context, _, userID, fallbackPhone, subject, body string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls = append(r.calls, userID+"|"+fallbackPhone+"|"+subject+"|"+body)
	return nil
}

func (r *recordingWhatsAppDispatcher) DispatchSMS(context.Context, string, string, string) error {
	return nil
}

func (r *recordingWhatsAppDispatcher) DispatchEmail(context.Context, string, string, string, string) error {
	return nil
}

func (r *recordingWhatsAppDispatcher) DispatchDirectWhatsApp(_ context.Context, _, phone, msg string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.directs = append(r.directs, phone+"|"+msg)
	return nil
}

func TestEventConsumer_SLAWhatsAppAndLeadAssignedChannelSync(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-internal-key")
	authSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		role := r.URL.Query().Get("functional_role")
		w.Header().Set("Content-Type", "application/json")
		if role == "gestor" {
			_, _ = w.Write([]byte(`{"data":[{"account_id":"gestor-1","email":"g1@imob.com","phone":"+5511988881111","name":"Gestor Um","functional_role":"gestor","is_active":true}]}`))
			return
		}
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer authSrv.Close()
	t.Setenv("AUTH_SERVICE_URL", authSrv.URL)

	hub := NewHub()
	brokerWS := registerRealtimeTestClient(hub, "tenant-sla", "broker-1", "corretor")
	brokerWS.Send = make(chan []byte, 16)
	hub.mu.Lock()
	hub.clients["tenant-sla"]["broker-1"][brokerWS] = true
	hub.mu.Unlock()
	inAppRepo := &mockInAppRepo{}
	inAppService := NewInAppNotificationService(inAppRepo, hub)

	waCh := &message.Channel{
		ID:            "wa-lead-1",
		TenantID:      "tenant-sla",
		Type:          message.ChannelTypeWhatsApp,
		Status:        message.ChannelStatusOpen,
		EntityType:    "lead",
		EntityID:      "lead-1",
		ExternalPhone: "5511977776666",
		Participants:  []string{},
	}
	msgRepo := &stubMessageRepo{
		getByRef: func(tenantID, refID, refType string) (*message.Channel, error) {
			if tenantID == "tenant-sla" && refID == "lead-1" && refType == "lead" {
				return waCh, nil
			}
			return nil, message.ErrChannelNotFound
		},
	}

	bus := newRealtimeTestEventBus()
	dispatcher := &recordingWhatsAppDispatcher{}
	consumer := NewEventConsumer(bus, NewMessageService(msgRepo, hub, nil, inAppService), inAppService).
		WithExternalDispatcher(dispatcher)
	require.NoError(t, consumer.Start(context.Background()))

	// 1. lead.escalated (notify_whatsapp) não pode chamar userID="" — resolve gestor-1 com telefone.
	escalatedHandler := bus.handlers["lead.escalated"]
	require.NotNil(t, escalatedHandler)
	require.NoError(t, escalatedHandler(context.Background(), realtimeTestEvent{
		id:   "evt-esc-1",
		name: "lead.escalated",
		payload: map[string]any{
			"lead_id":    "lead-1",
			"tenant_id":  "tenant-sla",
			"action":     "notify_whatsapp",
			"level":      2,
			"step_label": "Escalar para WhatsApp",
		},
	}))

	dispatcher.mu.Lock()
	require.Len(t, dispatcher.calls, 1)
	assert.Contains(t, dispatcher.calls[0], "gestor-1|+5511988881111|SLA Violado")
	dispatcher.calls = nil
	dispatcher.mu.Unlock()

	// 2. lead.first_contact_sla_violated dispara WA para broker atribuído + gestor.
	fcHandler := bus.handlers["lead.first_contact_sla_violated"]
	require.NotNil(t, fcHandler)
	require.NoError(t, fcHandler(context.Background(), realtimeTestEvent{
		id:   "evt-fc-1",
		name: "lead.first_contact_sla_violated",
		payload: map[string]any{
			"lead_id":            "lead-1",
			"tenant_id":          "tenant-sla",
			"assigned_broker_id": "broker-1",
			"minutes_overdue":    15,
			"sla_minutes":        60,
		},
	}))

	dispatcher.mu.Lock()
	require.Len(t, dispatcher.calls, 2)
	assert.Contains(t, dispatcher.calls[0], "broker-1||SLA primeiro contato violado")
	assert.Contains(t, dispatcher.calls[1], "gestor-1|+5511988881111|SLA primeiro contato violado")
	dispatcher.mu.Unlock()

	// 3. lead.assigned adiciona broker-1 ao canal WhatsApp do lead e emite channel_created.
	assignedHandler := bus.handlers["lead.assigned"]
	require.NotNil(t, assignedHandler)
	require.NoError(t, assignedHandler(context.Background(), realtimeTestEvent{
		id:   "evt-assigned-1",
		name: "lead.assigned",
		payload: map[string]any{
			"lead_id":   "lead-1",
			"lead_name": "Maria WhatsApp",
			"tenant_id": "tenant-sla",
			"broker_id": "broker-1",
			"channels":  []string{},
		},
	}))

	assert.Equal(t, 1, msgRepo.updateParticipantsCalls)
	assert.Contains(t, msgRepo.updateParticipantsValues, "broker-1")
	assert.True(t, hasRealtimeTestEventType(t, brokerWS, "channel_created"))
}

func TestEventConsumer_SignatureEnvelopeActivated_Idempotent(t *testing.T) {
	hub := NewHub()
	inAppRepo := &mockInAppRepo{}
	inAppService := NewInAppNotificationService(inAppRepo, hub)
	bus := newRealtimeTestEventBus()
	dispatcher := &recordingWhatsAppDispatcher{}
	sentRepo := &fakeSentExternals{
		ledger: make(map[string]bool),
		recent: make(map[string]bool),
	}

	consumer := NewEventConsumer(bus, NewMessageService(&stubMessageRepo{}, hub, nil, inAppService), inAppService).
		WithExternalDispatcher(dispatcher).
		WithSentExternalsRepo(sentRepo)
	require.NoError(t, consumer.Start(context.Background()))

	handler := bus.handlers["signature.envelope_activated"]
	require.NotNil(t, handler)

	evt := realtimeTestEvent{
		id:   "evt-env-1",
		name: "signature.envelope_activated",
		payload: map[string]any{
			"tenant_id": "tenant-sig",
			"signers": []map[string]any{
				{"name": "Comprador", "phone_number": "5511999998888", "signing_url": "https://sign.example/1"},
			},
		},
	}

	// Primeira entrega + redelivery RabbitMQ do mesmo evento.
	require.NoError(t, handler(context.Background(), evt))
	require.NoError(t, handler(context.Background(), evt))

	dispatcher.mu.Lock()
	defer dispatcher.mu.Unlock()
	assert.Len(t, dispatcher.directs, 1, "redelivery de signature.envelope_activated deve ser deduplicada")
}

func TestMessageService_Lote3_SessionStatusAndDeliveryFeedback(t *testing.T) {
	failSend := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/sessions":
			_, _ = w.Write([]byte(`[{"id":"uuid-l3","name":"tenant-l3","status":"ready"}]`))
		case "/api/sessions/uuid-l3/messages/send-text":
			if failSend {
				w.WriteHeader(http.StatusServiceUnavailable)
				_, _ = w.Write([]byte(`{"error":"disconnected","message":"session disconnected"}`))
				return
			}
			_, _ = w.Write([]byte(`{"messageId":"wa-ok-1","timestamp":1700000000}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cl, err := clients.NewOpenWAClient(clients.OpenWAConfig{APIKey: "k", BaseURL: srv.URL, Timeout: 5 * time.Second})
	require.NoError(t, err)
	owaSvc := NewOpenWAService(OpenWAServiceConfig{Client: cl})

	repo := newWaFullRepo()
	ch := &message.Channel{
		ID:                "ch-l3",
		TenantID:          "tenant-l3",
		Type:              message.ChannelTypeWhatsApp,
		Status:            message.ChannelStatusOpen,
		Participants:      []string{"op-1"},
		ExternalProvider:  "openwa",
		ExternalSessionID: "tenant-l3",
		ExternalPhone:     "5511999887766",
	}
	repo.seed(ch)

	svc := NewMessageService(repo, nil, nil, nil)
	svc.WithOpenWA(owaSvc)

	ctx := pkgcontext.WithFunctionalRole(msgTenantCtx("tenant-l3", "op-1"), "corretor")

	// enrichChannels popula SessionStatus canônico "CONNECTED".
	gotCh, err := svc.GetChannel(ctx, "ch-l3")
	require.NoError(t, err)
	assert.Equal(t, "CONNECTED", gotCh.SessionStatus)

	// Falha de envio popula delivery_status="failed" + delivery_error e persiste no repo.
	failSend = true
	failedMsg, err := svc.SendMessage(ctx, "ch-l3", "oi cliente")
	require.NoError(t, err)
	assert.Equal(t, "failed", failedMsg.DeliveryStatus)
	assert.Contains(t, failedMsg.DeliveryError, "session disconnected")
	require.NotEmpty(t, repo.deliveryUpdates)
	assert.Contains(t, repo.deliveryUpdates[0], "|failed|")

	// Sucesso popula delivery_status="sent".
	failSend = false
	okMsg, err := svc.SendMessage(ctx, "ch-l3", "agora vai")
	require.NoError(t, err)
	assert.Equal(t, "sent", okMsg.DeliveryStatus)
	assert.Empty(t, okMsg.DeliveryError)
}
