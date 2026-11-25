package clients

import (
	"context"
	"errors"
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
