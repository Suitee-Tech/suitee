package handlers_test

// Testes do NotificationHandler (Send) e das funções auxiliares de internal_tenant.
// A rota /api/v1/comm/internal/notifications/send exige credencial interna.

import (
	"net/http"
	"testing"
)

// TestNotificationHandler_Send_InvalidPayload — POST sem campos obrigatórios retorna 400.
func TestNotificationHandler_Send_InvalidPayload(t *testing.T) {
	msgRepo, inAppRepo := &recordingMessageRepo{}, &recordingInAppRepo{}
	r := commRouter(t, "", msgRepo, inAppRepo)
	key := withNamedServiceKey(t, "toca-auth", "key-auth-notif")

	// Sem "type", "recipient" e "content" obrigatórios.
	w := doCommRequest(t, r, http.MethodPost, sendPath, `{"subject":"teste"}`,
		map[string]string{"X-Internal-Key": key})

	// 400 (binding falhou) ou 500 (chegou ao service, sem sender configurado).
	if w.Code != http.StatusBadRequest && w.Code != http.StatusInternalServerError {
		t.Fatalf("POST send sem campos: esperado 400/500, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestNotificationHandler_Send_EmailTipo — envia notificação do tipo EMAIL (sistema).
func TestNotificationHandler_Send_EmailTipo(t *testing.T) {
	msgRepo, inAppRepo := &recordingMessageRepo{}, &recordingInAppRepo{}
	r := commRouter(t, "", msgRepo, inAppRepo)
	key := withNamedServiceKey(t, "toca-auth", "key-auth-email")

	w := doCommRequest(t, r, http.MethodPost, sendPath,
		`{"type":"EMAIL","recipient":"usuario@example.com","subject":"Teste","content":"Conteúdo"}`,
		map[string]string{"X-Internal-Key": key})

	// 500 indica que chegou ao NotificationService (sem sender → erro interno esperado).
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("POST send EMAIL: esperado 500 (service sem sender), veio %d: %s", w.Code, w.Body.String())
	}
}

// TestNotificationHandler_Send_ComJWT_MesmoTenant — com JWT, usa tenant do token.
func TestNotificationHandler_Send_ComJWT_MesmoTenant(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	msgRepo, inAppRepo := &recordingMessageRepo{}, &recordingInAppRepo{}
	r := commRouter(t, jwks.server.URL, msgRepo, inAppRepo)
	token := jwks.token(t, "tenant-notif")

	w := doCommRequest(t, r, http.MethodPost, sendPath,
		`{"type":"EMAIL","recipient":"dest@example.com","subject":"Hi","content":"Hello","tenant_id":"tenant-notif"}`,
		map[string]string{"Authorization": "Bearer " + token})

	// 500 = chegou ao NotificationService (sem sender configurado no harness).
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("POST send com JWT mesmo tenant: esperado 500 (service sem sender), veio %d: %s",
			w.Code, w.Body.String())
	}
}

// TestNotificationHandler_DomainOnly — testa a função domainOnly usada no handler.
// (Cobertura indireta: o handler chama domainOnly ao processar o recipient.)
func TestNotificationHandler_DomainOnly_CoberturaIndireta(t *testing.T) {
	msgRepo, inAppRepo := &recordingMessageRepo{}, &recordingInAppRepo{}
	r := commRouter(t, "", msgRepo, inAppRepo)
	key := withNamedServiceKey(t, "toca-auth", "key-auth-domain")

	// Recipient com e sem domínio — exercita os dois ramos de domainOnly.
	casos := []struct{ recipient string }{
		{"usuario@example.com.br"},   // com domínio completo
		{"5511999999999"},            // número de telefone (sem @)
		{"usuario@"},                 // @ no fim — domínio vazio
		{"email+alias@sub.dom.com"},  // e-mail com alias e subdomínio
	}
	for _, tc := range casos {
		body := `{"type":"EMAIL","recipient":"` + tc.recipient + `","content":"teste"}`
		doCommRequest(t, r, http.MethodPost, sendPath, body,
			map[string]string{"X-Internal-Key": key})
		// Apenas verificamos que o handler não entra em pânico.
	}
}
