package handlers_test

// Testes do EmailPrefsHandler (List, Update).
// Usa o router real com JWT de usuário para exercitar os dois handlers.

import (
	"net/http"
	"testing"
)

// TestEmailPrefsHandler_List_SemAutenticacao — List sem JWT retorna 401 ou 403.
func TestEmailPrefsHandler_List_SemAutenticacao(t *testing.T) {
	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, "", repo)

	w := doCommRequest(t, r, http.MethodGet, "/api/v1/notifications/email-prefs", "", nil)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("GET email prefs sem auth: esperado 401/403, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestEmailPrefsHandler_List_ComAutenticacao — List com JWT válido retorna 200.
func TestEmailPrefsHandler_List_ComAutenticacao(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-user-prefs", "tenant-prefs", "corretor")

	w := doCommRequest(t, r, http.MethodGet, "/api/v1/notifications/email-prefs", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("GET email prefs: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestEmailPrefsHandler_Update_HappyPath — PUT com payload válido retorna 200.
func TestEmailPrefsHandler_Update_HappyPath(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-user-prefs", "tenant-prefs", "corretor")

	body := `{"prefs":[{"category":"deal_updates","enabled":false},{"category":"proposals","enabled":true}]}`
	w := doCommRequest(t, r, http.MethodPut, "/api/v1/notifications/email-prefs", body,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusOK {
		t.Fatalf("PUT email prefs: esperado 200, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestEmailPrefsHandler_Update_PayloadInvalido — PUT sem prefs retorna 400.
func TestEmailPrefsHandler_Update_PayloadInvalido(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, jwks.server.URL, repo)
	token := jwks.tokenWithRole(t, "acc-user-prefs", "tenant-prefs", "corretor")

	// Sem o campo "prefs" obrigatório.
	w := doCommRequest(t, r, http.MethodPut, "/api/v1/notifications/email-prefs", `{}`,
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusBadRequest {
		t.Fatalf("PUT sem prefs: esperado 400, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestEmailPrefsHandler_Update_SemAutenticacao — PUT sem JWT retorna 401/403.
func TestEmailPrefsHandler_Update_SemAutenticacao(t *testing.T) {
	repo := newMinimalRepo(nil)
	r := commRouterWithRepo(t, "", repo)

	body := `{"prefs":[{"category":"marketing","enabled":false}]}`
	w := doCommRequest(t, r, http.MethodPut, "/api/v1/notifications/email-prefs", body, nil)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("PUT email prefs sem auth: esperado 401/403, veio %d: %s", w.Code, w.Body.String())
	}
}
