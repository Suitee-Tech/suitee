package supabase

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// O admin generate_link do GoTrue lê `redirect_to` no TOPO do payload; dentro de
// `options` ele é ignorado em silêncio e o link sai apontando para o site_url.
//
// Consequência real observada: o usuário clicava no email de recuperação e caía
// na raiz/login com a sessão de recuperação no fragmento da URL, sem tela para
// redefinir a senha. Este teste trava o formato do payload.
func TestGenerateRecoveryLinkSendsRedirectToAtTopLevel(t *testing.T) {
	var got map[string]interface{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/auth/v1/admin/generate_link" {
			t.Errorf("path = %q", r.URL.Path)
		}
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Errorf("decode payload: %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"action_link":"http://auth/verify?token=x&type=recovery&redirect_to=http://app/reset-password"}`))
	}))
	defer server.Close()

	client := &AuthClient{
		baseURL:        server.URL,
		anonKey:        "anon",
		serviceRoleKey: "service",
		httpClient:     server.Client(),
	}

	link, err := client.GenerateRecoveryLink(context.Background(), "usuario@example.com", "http://app/reset-password")
	if err != nil {
		t.Fatalf("GenerateRecoveryLink: %v", err)
	}
	if link == "" {
		t.Fatal("link vazio")
	}

	if got["redirect_to"] != "http://app/reset-password" {
		t.Fatalf("redirect_to no topo = %v, want http://app/reset-password", got["redirect_to"])
	}
	// `options.redirect_to` era a forma antiga e é ignorada pelo GoTrue.
	if _, exists := got["options"]; exists {
		t.Fatalf("payload não deve usar options: %v", got["options"])
	}
	if got["type"] != "recovery" || got["email"] != "usuario@example.com" {
		t.Fatalf("campos básicos ausentes: %v", got)
	}
}

// Sem redirect o payload não deve ganhar a chave, para não enviar vazio.
func TestGenerateRecoveryLinkOmitsRedirectWhenEmpty(t *testing.T) {
	var got map[string]interface{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"action_link":"http://auth/verify?token=x"}`))
	}))
	defer server.Close()

	client := &AuthClient{baseURL: server.URL, anonKey: "a", serviceRoleKey: "s", httpClient: server.Client()}
	if _, err := client.GenerateRecoveryLink(context.Background(), "u@example.com", ""); err != nil {
		t.Fatalf("GenerateRecoveryLink: %v", err)
	}
	if _, exists := got["redirect_to"]; exists {
		t.Fatalf("redirect_to não deveria existir: %v", got["redirect_to"])
	}
}
