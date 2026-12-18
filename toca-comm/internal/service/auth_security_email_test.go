package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeAuthDomainEvent struct {
	name    string
	payload interface{}
}

func (e fakeAuthDomainEvent) Name() string         { return e.name }
func (e fakeAuthDomainEvent) Payload() interface{} { return e.payload }
func (e fakeAuthDomainEvent) EventID() string      { return "" }

func TestAuthEventHandler_SecurityAndPortalActivationEmails(t *testing.T) {
	var sent []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		sent = append(sent, body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"email_ok"}`))
	}))
	defer server.Close()

	emailSvc := newResendContractService(server)
	handler := NewAuthEventHandler(emailSvc, nil)

	if err := handler.HandleMFACodeRequested(context.Background(), fakeAuthDomainEvent{
		name:    "auth.mfa_code.requested",
		payload: MFACodeRequestedEvent{Email: "user@suitee.com.br", Code: "482913", Purpose: "login"},
	}); err != nil {
		t.Fatalf("HandleMFACodeRequested: %v", err)
	}

	if err := handler.HandlePortalActivationRequested(context.Background(), fakeAuthDomainEvent{
		name:    "auth.portal_activation.requested",
		payload: PortalActivationRequestedEvent{Email: "cliente@suitee.com.br", Code: "918273"},
	}); err != nil {
		t.Fatalf("HandlePortalActivationRequested: %v", err)
	}

	if len(sent) != 2 {
		t.Fatalf("expected 2 emails sent, got %d", len(sent))
	}
	if !strings.Contains(sent[0]["subject"].(string), "Código de segurança") || !strings.Contains(sent[0]["html"].(string), "482913") {
		t.Fatalf("unexpected MFA security email payload: %#v", sent[0])
	}
	if !strings.Contains(sent[1]["subject"].(string), "Portal do Cliente") || !strings.Contains(sent[1]["html"].(string), "918273") {
		t.Fatalf("unexpected portal activation email payload: %#v", sent[1])
	}
}
