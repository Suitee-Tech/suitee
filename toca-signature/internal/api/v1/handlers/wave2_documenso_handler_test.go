package handlers_test

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-signature/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
)

func TestDocumensoWebhookHandler_StaticWebhookIDGeneratesDistinctDeliveries(t *testing.T) {
	env := &envelope.SignatureEnvelope{
		ID:                 "env-local-1",
		TenantID:           "tenant-doc",
		ContractID:         "contract-doc",
		ExternalEnvelopeID: "env_doc_123",
		Kind:               envelope.EnvelopeKindContract,
		Status:             envelope.StatusPending,
		Signers: []envelope.Signer{
			{
				SignerID: "s1",
				Name:     "Maria",
				Email:    "maria@example.com",
				Role:     envelope.SignerRoleSign,
				Status:   envelope.SignerStatusPending,
			},
		},
	}
	repo := &fakeRepo{
		envByExternal: map[string]*envelope.SignatureEnvelope{
			"env_doc_123": env,
		},
	}

	bus := &stubBus{}
	svc := service.NewWebhookService(repo, bus)
	h := handlers.NewDocumensoWebhookHandler(svc, "doc-secret")

	r := gin.New()
	r.POST("/webhooks/documenso", h.Receive)

	send := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/webhooks/documenso", bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Documenso-Secret", "doc-secret")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	w1 := send(`{"event":"DOCUMENT_SENT","webhookId":"wh_static_id","payload":{"envelopeId":"env_doc_123","status":"PENDING"}}`)
	if w1.Code != http.StatusOK {
		t.Fatalf("DOCUMENT_SENT status = %d", w1.Code)
	}
	w2 := send(`{"event":"DOCUMENT_OPENED","webhookId":"wh_static_id","payload":{"envelopeId":"env_doc_123","status":"PENDING","recipient":[{"id":1,"email":"maria@example.com","readStatus":"OPENED"}]}}`)
	if w2.Code != http.StatusOK {
		t.Fatalf("DOCUMENT_OPENED status = %d", w2.Code)
	}

	if len(repo.webhooks) != 2 {
		t.Fatalf("expected 2 distinct webhook deliveries recorded, got %d (%v)", len(repo.webhooks), repo.webhooks)
	}
	if repo.webhooks[0] == repo.webhooks[1] {
		t.Fatalf("delivery IDs collided: %v", repo.webhooks)
	}
	if env.Signers[0].Status != envelope.SignerStatusViewed {
		t.Fatalf("expected DOCUMENT_OPENED to advance signer to VIEWED, got %s", env.Signers[0].Status)
	}
}
