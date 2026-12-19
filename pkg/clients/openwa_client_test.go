package clients

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// openwaTestServer monta um httptest.Server com handlers configuráveis
// por path. Reutilizável em todos os subtests.
func openwaTestServer(t *testing.T, handlers map[string]http.HandlerFunc) (*httptest.Server, *OpenWAClient) {
	t.Helper()
	mux := http.NewServeMux()
	for path, fn := range handlers {
		mux.HandleFunc(path, fn)
	}
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)

	cl, err := NewOpenWAClient(OpenWAConfig{
		APIKey:  "test-key",
		BaseURL: srv.URL,
		Timeout: 5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}
	return srv, cl
}

func TestNewOpenWAClient_MissingConfig(t *testing.T) {
	t.Run("missing both", func(t *testing.T) {
		_, err := NewOpenWAClient(OpenWAConfig{})
		if err == nil {
			t.Fatal("expected ErrOpenWANotConfigured, got nil")
		}
	})
	t.Run("missing api key", func(t *testing.T) {
		_, err := NewOpenWAClient(OpenWAConfig{BaseURL: "http://localhost:2785"})
		if err == nil {
			t.Fatal("expected ErrOpenWANotConfigured, got nil")
		}
	})
	t.Run("missing base url", func(t *testing.T) {
		_, err := NewOpenWAClient(OpenWAConfig{APIKey: "key"})
		if err == nil {
			t.Fatal("expected ErrOpenWANotConfigured, got nil")
		}
	})
}

func TestNormalizeToWhatsAppID(t *testing.T) {
	cases := []struct {
		input string
		want  string
	}{
		// Números brasileiros válidos (DDI 55 + DDD 2 + número 8-9 dígitos)
		{"+5511999990000", "5511999990000@c.us"},
		{"5511999990000", "5511999990000@c.us"},
		{"55 (11) 99999-0000", "5511999990000@c.us"},
		// Já está no formato correto — passa inalterado
		{"5511999990000@c.us", "5511999990000@c.us"},
		// Formato legado → convertido para @c.us
		{"5511999990000@s.whatsapp.net", "5511999990000@c.us"},
		// Grupos — passados inalterados (JID @g.us não é normalizado)
		{"123456789012345@g.us", "123456789012345@g.us"},
		// Inválidos — retornam vazio
		{"", ""},
		{"abc", ""},
		// Muito curto: < 10 dígitos (Fix S6)
		{"12345678", ""},   // 8 dígitos → rejeitado
		{"123456789", ""},  // 9 dígitos → rejeitado (< 10)
		// Exatamente 10 dígitos → aceito (DDD + número 8 dígitos sem DDI)
		{"1199990000", "1199990000@c.us"},
	}
	for _, tc := range cases {
		got := normalizeToWhatsAppID(tc.input)
		if got != tc.want {
			t.Errorf("normalizeToWhatsAppID(%q) = %q, want %q", tc.input, got, tc.want)
		}
	}
}

func TestExtractPhoneFromWhatsAppID(t *testing.T) {
	cases := []struct {
		input string
		want  string
	}{
		{"5511999990000@s.whatsapp.net", "5511999990000"},
		{"5511999990000", "5511999990000"},
		{"", ""},
	}
	for _, tc := range cases {
		got := ExtractPhoneFromWhatsAppID(tc.input)
		if got != tc.want {
			t.Errorf("ExtractPhoneFromWhatsAppID(%q) = %q, want %q", tc.input, got, tc.want)
		}
	}
}

func TestOpenWAClient_SendText_Success(t *testing.T) {
	// SendText faz dois round-trips:
	// 1. GET /api/sessions?name=tenant-123&limit=1 → resolve UUID da sessão
	// 2. POST /api/sessions/:uuid/messages/send-text → envia mensagem
	const uuid = "uuid-tenant-123"
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Query().Get("name") != "tenant-123" {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-123","status":"CONNECTED"}]`))
		},
		"/api/sessions/" + uuid + "/messages/send-text": func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("X-API-Key") != "test-key" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			if r.Method != http.MethodPost {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"id":"msg-abc","to":"5511999990000@c.us"}`))
		},
	})

	res, err := cl.SendText(context.Background(), "tenant-123", "+5511999990000", "Olá!")
	if err != nil {
		t.Fatalf("SendText: %v", err)
	}
	if res.MessageID != "msg-abc" {
		t.Errorf("MessageID = %q, want %q", res.MessageID, "msg-abc")
	}
	if res.SessionID != "tenant-123" {
		t.Errorf("SessionID = %q, want %q", res.SessionID, "tenant-123")
	}
}

func TestOpenWAClient_SendText_SessionNotFound(t *testing.T) {
	// GET /api/sessions?name=unknown → array vazio → resolveSessionUUID retorna ErrOpenWASessionNotFound
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`[]`)) // sessão não encontrada
		},
	})

	_, err := cl.SendText(context.Background(), "unknown", "5511999990000", "teste")
	if err == nil {
		t.Fatal("expected error, got nil")
	}
	// deve envolver ErrOpenWASessionNotFound
	if !isOpenWASessionNotFound(err) {
		t.Errorf("expected ErrOpenWASessionNotFound in err chain, got: %v", err)
	}
}

func TestOpenWAClient_SendText_EmptyBody(t *testing.T) {
	_, cl := openwaTestServer(t, nil)
	_, err := cl.SendText(context.Background(), "tenant-123", "5511999990000", "")
	if err == nil {
		t.Fatal("expected error for empty body")
	}
}

func TestOpenWAClient_SendText_InvalidPhone(t *testing.T) {
	_, cl := openwaTestServer(t, nil)
	_, err := cl.SendText(context.Background(), "tenant-123", "nao-e-numero", "olá")
	if err == nil {
		t.Fatal("expected ErrOpenWAInvalidRecipient")
	}
}

func TestOpenWAClient_GetSessionStatus_Connected(t *testing.T) {
	// GET /api/sessions?name=tenant-abc&limit=1 → array com sessão
	// O status raw "ready" é mapeado para OpenWASessionStatusConnected pelo client.
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Query().Get("name") != "tenant-abc" {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`[{"id":"uuid-abc","name":"tenant-abc","status":"ready"}]`))
		},
	})

	sess, err := cl.GetSessionStatus(context.Background(), "tenant-abc")
	if err != nil {
		t.Fatalf("GetSessionStatus: %v", err)
	}
	if sess.Status != OpenWASessionStatusConnected {
		t.Errorf("Status = %q, want CONNECTED", sess.Status)
	}
}

func TestOpenWAClient_GetSessionStatus_NotFound(t *testing.T) {
	// GET /api/sessions?name=no-session → array vazio → ErrOpenWASessionNotFound
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`[]`))
		},
	})

	_, err := cl.GetSessionStatus(context.Background(), "no-session")
	if !isOpenWASessionNotFound(err) {
		t.Errorf("expected ErrOpenWASessionNotFound, got: %v", err)
	}
}

func TestOpenWAClient_CreateSession_QRRequired(t *testing.T) {
	// CreateSession faz:
	// 1. GET /api/sessions?name=new-tenant → array vazio (sessão não existe)
	// 2. POST /api/sessions → cria sessão com status "qr_ready"
	// 3. GET /api/sessions/uuid-new/qr → retorna QR code
	const uuid = "uuid-new"
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			switch r.Method {
			case http.MethodGet:
				// primeira chamada: GET para verificar se já existe
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write([]byte(`[]`)) // sessão não encontrada → array vazio
			case http.MethodPost:
				// segunda chamada: POST para criar
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write([]byte(`{"id":"` + uuid + `","name":"new-tenant","status":"qr_ready"}`))
			default:
				w.WriteHeader(http.StatusMethodNotAllowed)
			}
		},
		"/api/sessions/" + uuid + "/qr": func(w http.ResponseWriter, r *http.Request) {
			// fetchQRCode: GET /api/sessions/:uuid/qr
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"qrCode":"base64data=="}`))
		},
	})

	sess, err := cl.CreateSession(context.Background(), "new-tenant")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if sess.Status != OpenWASessionStatusQRRequired {
		t.Errorf("Status = %q, want QR_REQUIRED", sess.Status)
	}
	if sess.QRCode == "" {
		t.Error("expected QRCode to be set")
	}
}

func TestOpenWAClient_DeleteSession_OK(t *testing.T) {
	// DeleteSession faz:
	// 1. GET /api/sessions?name=tenant-del → resolve UUID
	// 2. DELETE /api/sessions/:uuid
	const uuid = "uuid-del"
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			if r.URL.Query().Get("name") != "tenant-del" {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-del"}]`))
		},
		"/api/sessions/" + uuid: func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodDelete {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			w.WriteHeader(http.StatusNoContent)
		},
	})

	if err := cl.DeleteSession(context.Background(), "tenant-del"); err != nil {
		t.Fatalf("DeleteSession: %v", err)
	}
}

func TestNormalizeSessionStatus(t *testing.T) {
	cases := []struct {
		raw  string
		want OpenWASessionStatus
	}{
		{"ready", OpenWASessionStatusConnected},
		{"CONNECTED", OpenWASessionStatusConnected},
		{"connected", OpenWASessionStatusConnected},
		{"qr_ready", OpenWASessionStatusQRRequired},
		{"QR_REQUIRED", OpenWASessionStatusQRRequired},
		{"qr", OpenWASessionStatusQRRequired},
		{"initializing", OpenWASessionStatusInitializing},
		{"LOADING", OpenWASessionStatusInitializing},
		{"authenticating", OpenWASessionStatusInitializing},
		{"disconnected", OpenWASessionStatusDisconnected},
		{"failed", OpenWASessionStatusDisconnected},
	}
	for _, tc := range cases {
		if got := NormalizeSessionStatus(tc.raw); got != tc.want {
			t.Errorf("NormalizeSessionStatus(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}
}

func TestOpenWAClient_SendMediaWithOptions_RoutesAndDTO(t *testing.T) {
	const uuid = "uuid-media-tenant"
	var capturedPath string
	var capturedBody map[string]any

	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-m","status":"ready"}]`))
		},
		"/api/sessions/" + uuid + "/messages/": func(w http.ResponseWriter, r *http.Request) {
			capturedPath = r.URL.Path
			raw, _ := io.ReadAll(r.Body)
			capturedBody = nil
			_ = json.Unmarshal(raw, &capturedBody)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"messageId":"wa-msg-99","timestamp":1700000000}`))
		},
	})

	cases := []struct {
		name        string
		req         OpenWAMediaRequest
		wantPath    string
		wantCaption bool
	}{
		{
			name:        "image base64",
			req:         OpenWAMediaRequest{Mimetype: "image/png", Filename: "foto.png", Caption: "Fachada", Base64: "AQID"},
			wantPath:    "/api/sessions/" + uuid + "/messages/send-image",
			wantCaption: true,
		},
		{
			name:        "video url",
			req:         OpenWAMediaRequest{Mimetype: "video/mp4", Filename: "tour.mp4", Caption: "Tour", URL: "https://cdn.example.com/tour.mp4"},
			wantPath:    "/api/sessions/" + uuid + "/messages/send-video",
			wantCaption: true,
		},
		{
			name:        "audio omits caption",
			req:         OpenWAMediaRequest{Mimetype: "audio/ogg; codecs=opus", Filename: "voz.ogg", Caption: "ignorar", Base64: "AQID"},
			wantPath:    "/api/sessions/" + uuid + "/messages/send-audio",
			wantCaption: false,
		},
		{
			name:        "pdf document",
			req:         OpenWAMediaRequest{Mimetype: "application/pdf", Filename: "contrato.pdf", Caption: "Segue PDF", Base64: "JVBERi0x"},
			wantPath:    "/api/sessions/" + uuid + "/messages/send-document",
			wantCaption: true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res, err := cl.SendMediaWithOptions(context.Background(), "tenant-m", "+5511999990000", tc.req)
			if err != nil {
				t.Fatalf("SendMediaWithOptions: %v", err)
			}
			if res.MessageID != "wa-msg-99" {
				t.Fatalf("MessageID = %q, want wa-msg-99", res.MessageID)
			}
			if capturedPath != tc.wantPath {
				t.Fatalf("endpoint path = %q, want %q", capturedPath, tc.wantPath)
			}
			if capturedBody["chatId"] != "5511999990000@c.us" {
				t.Fatalf("chatId = %v, want 5511999990000@c.us", capturedBody["chatId"])
			}
			if _, ok := capturedBody["to"]; ok {
				t.Fatal("legacy key 'to' must not be sent")
			}
			if _, ok := capturedBody["media_url"]; ok {
				t.Fatal("legacy key 'media_url' must not be sent")
			}
			_, hasCaption := capturedBody["caption"]
			if hasCaption != tc.wantCaption {
				t.Fatalf("hasCaption = %v, want %v (body=%v)", hasCaption, tc.wantCaption, capturedBody)
			}
		})
	}
}

func TestExtractPhoneFromWhatsAppID_SpecialJIDs(t *testing.T) {
	if got := ExtractPhoneFromWhatsAppID("5511999990000@c.us"); got != "5511999990000" {
		t.Fatalf("c.us got %q", got)
	}
	for _, special := range []string{
		"1203630212345@g.us",
		"1203630212345@newsletter",
		"status@broadcast",
		"987654321012@lid",
	} {
		if got := ExtractPhoneFromWhatsAppID(special); got != "" {
			t.Fatalf("special JID %q must extract empty phone, got %q", special, got)
		}
	}
	if !IsNonDirectWhatsAppJID("1203@g.us") || !IsNonDirectWhatsAppJID("abc@newsletter") || !IsNonDirectWhatsAppJID("status@broadcast") {
		t.Fatal("IsNonDirectWhatsAppJID failed to detect non-direct JIDs")
	}
}

func TestOpenWAClient_RegisterWebhook_UpdatesMissingEventsAndHelpers(t *testing.T) {
	const uuid = "uuid-wh-1"
	putCalled := false
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-wh","status":"ready"}]`))
		},
		"/api/sessions/" + uuid + "/webhooks": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"wh-9","url":"http://toca-comm:8086/api/v1/webhooks/openwa","events":["message.received","session.status"]}]`))
		},
		"/api/sessions/" + uuid + "/webhooks/wh-9": func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPut {
				putCalled = true
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"id":"wh-9"}`))
		},
		"/api/sessions/" + uuid + "/contacts/": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"contactId":"123@lid","phone":"5511988887777"}`))
		},
		"/api/sessions/" + uuid + "/messages": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			b64 := base64.StdEncoding.EncodeToString([]byte("%PDF-1.4\n%%EOF"))
			_, _ = w.Write([]byte(`{"messages":[{"id":"m1","media":{"mimetype":"application/pdf","filename":"doc.pdf","data":"` + b64 + `"}}]}`))
		},
	})

	id, err := cl.RegisterWebhook(context.Background(), "tenant-wh", "http://toca-comm:8086/api/v1/webhooks/openwa", "sec", []string{"message.received", "session.status", "session.authenticated"})
	if err != nil {
		t.Fatalf("RegisterWebhook: %v", err)
	}
	if id != "wh-9" || !putCalled {
		t.Fatalf("expected PUT sync for missing session.authenticated (id=%q, putCalled=%v)", id, putCalled)
	}

	phone, err := cl.ResolveContactPhone(context.Background(), "tenant-wh", "123@lid")
	if err != nil || phone != "5511988887777" {
		t.Fatalf("ResolveContactPhone = (%q, %v)", phone, err)
	}

	raw, mime, fname, err := cl.FetchMessageMedia(context.Background(), "tenant-wh", "5511988887777@c.us", "m1")
	if err != nil || mime != "application/pdf" || fname != "doc.pdf" || len(raw) == 0 {
		t.Fatalf("FetchMessageMedia = (%d bytes, %q, %q, %v)", len(raw), mime, fname, err)
	}
}

func TestOpenWAClient_GetContact_Variants(t *testing.T) {
	const uuid = "uuid-contact-1"
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-c","status":"ready"}]`))
		},
		"/api/sessions/" + uuid + "/contacts/5511900000002%40c.us": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":{"id":"5511900000002@c.us","verifiedName":"Empresa Exemplo","isBusiness":true,"profilePicUrl":"https://pps.whatsapp.net/empresa.jpg"}}`))
		},
		"/api/sessions/" + uuid + "/contacts/5511900000000%40c.us": func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusNotFound)
		},
	})

	contact, err := cl.GetContact(context.Background(), "tenant-c", "5511900000002@c.us")
	if err != nil || contact == nil {
		t.Fatalf("GetContact = (%+v, %v)", contact, err)
	}
	if contact.VerifiedName != "Empresa Exemplo" || !contact.IsBusiness || contact.ProfilePicURL != "https://pps.whatsapp.net/empresa.jpg" {
		t.Fatalf("unexpected contact: %+v", contact)
	}
	missing, err := cl.GetContact(context.Background(), "tenant-c", "5511900000000@c.us")
	if err != nil || missing != nil {
		t.Fatalf("expected (nil, nil) on 404, got (%+v, %v)", missing, err)
	}
}

func TestOpenWAClient_CreateSession_ExistingQRRequiredIsIdempotent(t *testing.T) {
	const uuid = "uuid-qr-ready"
	startCalled := false

	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet {
				t.Fatalf("unexpected method %s on /api/sessions", r.Method)
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-qr","status":"qr_ready"}]`))
		},
		"/api/sessions/" + uuid + "/qr": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"qrCode":"data:image/png;base64,QR_ACTIVE=="}`))
		},
		"/api/sessions/" + uuid + "/start": func(w http.ResponseWriter, r *http.Request) {
			startCalled = true
			w.WriteHeader(http.StatusBadRequest)
		},
	})

	sess, err := cl.CreateSession(context.Background(), "tenant-qr")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if startCalled {
		t.Fatal("CreateSession must not call /start when active qr_code already exists")
	}
	if sess.Status != OpenWASessionStatusQRRequired || sess.QRCode != "QR_ACTIVE==" {
		t.Fatalf("got status=%q qr=%q", sess.Status, sess.QRCode)
	}
}

func TestOpenWAClient_CreateSession_AlreadyStartedAndInitializingWaitsForQR(t *testing.T) {
	const uuid = "uuid-init"
	polls := 0

	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			polls++
			w.Header().Set("Content-Type", "application/json")
			if polls <= 2 {
				// First GET in CreateSession sees disconnected; second in startExistingSession resolves uuid
				_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-init","status":"disconnected"}]`))
				return
			}
			if polls == 3 {
				_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-init","status":"initializing"}]`))
				return
			}
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"tenant-init","status":"qr_ready"}]`))
		},
		"/api/sessions/" + uuid + "/start": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"message":"Session is already started"}`))
		},
		"/api/sessions/" + uuid + "/qr": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"qrCode":"QR_READY_AFTER_POLL=="}`))
		},
	})

	sess, err := cl.CreateSession(context.Background(), "tenant-init")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if sess.Status != OpenWASessionStatusQRRequired || sess.QRCode != "QR_READY_AFTER_POLL==" {
		t.Fatalf("got status=%q qr=%q", sess.Status, sess.QRCode)
	}
}

// isOpenWASessionNotFound verifica se o erro envolve ErrOpenWASessionNotFound
// (pode ser wrapped via fmt.Errorf("%w", ...)).
func isOpenWASessionNotFound(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, ErrOpenWASessionNotFound) ||
		containsString(err.Error(), "session not found")
}

func containsString(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub ||
		len(sub) == 0 ||
		(len(s) > 0 && findSubstring(s, sub)))
}

func findSubstring(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
