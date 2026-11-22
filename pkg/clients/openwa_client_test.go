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
		{"+5511999990000", "5511999990000@s.whatsapp.net"},
		{"5511999990000", "5511999990000@s.whatsapp.net"},
		{"55 (11) 99999-0000", "5511999990000@s.whatsapp.net"},
		{"5511999990000@s.whatsapp.net", "5511999990000@s.whatsapp.net"},
		{"", ""},
		{"abc", ""},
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
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/v1/sessions/tenant-123/messages/send": func(w http.ResponseWriter, r *http.Request) {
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
			_, _ = w.Write([]byte(`{"id":"msg-abc","to":"5511999990000@s.whatsapp.net"}`))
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
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/v1/sessions/unknown/messages/send": func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"error":"session not found"}`))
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
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/v1/sessions/tenant-abc": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"session_id":"tenant-abc","status":"CONNECTED"}`))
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
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/v1/sessions/no-session": func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusNotFound)
		},
	})

	_, err := cl.GetSessionStatus(context.Background(), "no-session")
	if !isOpenWASessionNotFound(err) {
		t.Errorf("expected ErrOpenWASessionNotFound, got: %v", err)
	}
}

func TestOpenWAClient_CreateSession_QRRequired(t *testing.T) {
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/v1/sessions": func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"session_id":"new-tenant","status":"QR_REQUIRED","qr_code":"base64data=="}`))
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
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/v1/sessions/tenant-del": func(w http.ResponseWriter, r *http.Request) {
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
