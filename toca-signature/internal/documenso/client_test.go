package documenso_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/documenso"
)

// ─── Fake CredentialProvider ──────────────────────────────────────────────────

type fakeCredProvider struct {
	creds *documenso.DocumensoCredentials
}

func (f *fakeCredProvider) GetDocumenso(_ context.Context, _ string) (*documenso.DocumensoCredentials, error) {
	return f.creds, nil
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// newTestServer cria um httptest.Server que serve os handlers fornecidos em sequência.
// Cada handler é removido após ser chamado (um uso por handler).
func newTestServer(t *testing.T, handlers ...http.HandlerFunc) *httptest.Server {
	t.Helper()
	calls := make(chan http.HandlerFunc, len(handlers))
	for _, h := range handlers {
		calls <- h
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case h := <-calls:
			h(w, r)
		default:
			t.Errorf("inesperado: %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func jsonBody(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return b
}

func newClient(t *testing.T, baseURL string) *documenso.Client {
	t.Helper()
	creds := &documenso.DocumensoCredentials{
		BaseURL:       baseURL,
		APIKey:        "test-api-key",
		WebhookSecret: "test-secret",
	}
	return documenso.NewClient(&fakeCredProvider{creds: creds})
}

// ─── Testes ───────────────────────────────────────────────────────────────────

func TestCreateEnvelope_Success(t *testing.T) {
	var capturedPayload map[string]any
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		// API v2: POST /api/v2/envelope/create (multipart) — aceitar qualquer método POST
		if r.Method != http.MethodPost {
			t.Errorf("inesperado: %s %s", r.Method, r.URL.Path)
		}
		if err := r.ParseMultipartForm(4 << 20); err != nil {
			t.Fatalf("ParseMultipartForm: %v", err)
		}
		if raw := r.FormValue("payload"); raw != "" {
			if err := json.Unmarshal([]byte(raw), &capturedPayload); err != nil {
				t.Fatalf("unmarshal payload: %v", err)
			}
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write(jsonBody(t, documenso.CreateDocumentResponse{
			EnvelopeID: "env-42",
		}))
	})

	c := newClient(t, srv.URL)
	env, err := c.CreateEnvelope(context.Background(), "tenant-1", "Contrato de Locação 2026", false)
	if err != nil {
		t.Fatalf("CreateEnvelope: %v", err)
	}
	if env.ID != "env-42" {
		t.Errorf("ID esperado=env-42, got=%s", env.ID)
	}
	if env.Attributes.Name != "Contrato de Locação 2026" {
		t.Errorf("Name esperado='Contrato de Locação 2026', got=%s", env.Attributes.Name)
	}
	meta, _ := capturedPayload["meta"].(map[string]any)
	if meta["language"] != "pt-BR" || meta["timezone"] != "America/Sao_Paulo" || meta["dateFormat"] != "dd/MM/yyyy HH:mm" {
		t.Fatalf("meta esperado pt-BR/America/Sao_Paulo/dd/MM/yyyy HH:mm, got=%#v", meta)
	}
	if _, hasOrder := meta["signingOrder"]; hasOrder {
		t.Errorf("signingOrder não deveria estar presente em modo paralelo: %#v", meta)
	}
}

func TestCreateEnvelope_SequentialAndEnvOverrides(t *testing.T) {
	t.Setenv("DOCUMENSO_DEFAULT_TIMEZONE", "America/Fortaleza")
	var capturedPayload map[string]any
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseMultipartForm(4 << 20); err != nil {
			t.Fatalf("ParseMultipartForm: %v", err)
		}
		_ = json.Unmarshal([]byte(r.FormValue("payload")), &capturedPayload)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write(jsonBody(t, documenso.CreateDocumentResponse{EnvelopeID: "env-43"}))
	})

	c := newClient(t, srv.URL)
	if _, err := c.CreateEnvelope(context.Background(), "tenant-1", "Proposta", true); err != nil {
		t.Fatalf("CreateEnvelope sequential: %v", err)
	}
	meta, _ := capturedPayload["meta"].(map[string]any)
	if meta["signingOrder"] != "SEQUENTIAL" || meta["language"] != "pt-BR" || meta["timezone"] != "America/Fortaleza" {
		t.Fatalf("meta sequential inesperado: %#v", meta)
	}
}

func TestCreateEnvelope_APIError(t *testing.T) {
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write(jsonBody(t, map[string]string{"message": "Unauthorized"}))
	})

	c := newClient(t, srv.URL)
	_, err := c.CreateEnvelope(context.Background(), "tenant-1", "Contrato", false)
	if err == nil {
		t.Fatal("esperado erro, got nil")
	}
}

func TestGetEnvelope_Success(t *testing.T) {
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		// API v2: GET /api/v2/envelope/99
		if r.Method != http.MethodGet || r.URL.Path != "/api/v2/envelope/99" {
			t.Errorf("inesperado: %s %s", r.Method, r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(jsonBody(t, documenso.DocumentMeta{
			ID:     "99",
			Title:  "Contrato",
			Status: documenso.DocumentStatusPending,
		}))
	})

	c := newClient(t, srv.URL)
	env, err := c.GetEnvelope(context.Background(), "tenant-1", "99")
	if err != nil {
		t.Fatalf("GetEnvelope: %v", err)
	}
	if env.Attributes.Status != "running" {
		t.Errorf("Status esperado=running, got=%s", env.Attributes.Status)
	}
}

func TestAddSigner_Success(t *testing.T) {
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		// API v2: POST /api/v2/envelope/recipient/create-many
		if r.Method != http.MethodPost {
			t.Errorf("método esperado POST, got=%s", r.Method)
		}
		now := time.Now()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		// API v2 retorna {data: [...]}
		_, _ = w.Write(jsonBody(t, map[string]any{
			"data": []documenso.RecipientResource{
				{
					ID:           7,
					DocumentID:   42,
					Name:         "João Silva",
					Email:        "joao@exemplo.com",
					Role:         documenso.RecipientRoleSigner,
					Status:       documenso.RecipientStatusPending,
					SigningToken: "tok_abc123",
					SigningURL:   "https://sign.suitee.com.br/sign/tok_abc123",
					SignedAt:     &now,
				},
			},
		}))
	})

	c := newClient(t, srv.URL)
	signer, err := c.AddSigner(context.Background(), "tenant-1", "42", clicksign.SignerRequest{
		Name:  "João Silva",
		Email: "joao@exemplo.com",
	})
	if err != nil {
		t.Fatalf("AddSigner: %v", err)
	}
	if signer.ID != "7" {
		t.Errorf("ID esperado=7, got=%s", signer.ID)
	}
	if signer.Attributes.Email != "joao@exemplo.com" {
		t.Errorf("Email esperado=joao@exemplo.com, got=%s", signer.Attributes.Email)
	}
	// SigningToken deve ser armazenado em RequestSignatureKey
	if signer.Attributes.RequestSignatureKey != "tok_abc123" {
		t.Errorf("RequestSignatureKey esperado=tok_abc123, got=%s", signer.Attributes.RequestSignatureKey)
	}
}

func TestListSigners_Empty(t *testing.T) {
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		// API v2: GET /api/v2/envelope/42 retorna DocumentMeta com recipients embutidos
		if r.Method != http.MethodGet {
			t.Errorf("método esperado GET, got=%s", r.Method)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(jsonBody(t, documenso.DocumentMeta{
			ID:         "42",
			Title:      "Contrato",
			Status:     documenso.DocumentStatusDraft,
			Recipients: []documenso.RecipientResource{},
		}))
	})

	c := newClient(t, srv.URL)
	signers, err := c.ListSigners(context.Background(), "tenant-1", "42")
	if err != nil {
		t.Fatalf("ListSigners: %v", err)
	}
	if len(signers) != 0 {
		t.Errorf("esperado 0 signers, got=%d", len(signers))
	}
}

func TestCancelEnvelope_Success(t *testing.T) {
	srv := newTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("método esperado POST, got=%s", r.Method)
		}
		w.WriteHeader(http.StatusOK)
	})

	c := newClient(t, srv.URL)
	err := c.CancelEnvelope(context.Background(), "tenant-1", "42")
	if err != nil {
		t.Fatalf("CancelEnvelope: %v", err)
	}
}

// ─── Testes de webhook ────────────────────────────────────────────────────────

func TestVerifySecret_Valid(t *testing.T) {
	err := documenso.VerifySecret("my-secret", "my-secret")
	if err != nil {
		t.Fatalf("esperado nil, got=%v", err)
	}
}

func TestVerifySecret_Invalid(t *testing.T) {
	err := documenso.VerifySecret("wrong", "my-secret")
	if err == nil {
		t.Fatal("esperado erro para segredo inválido")
	}
}

func TestVerifySecret_Empty(t *testing.T) {
	err := documenso.VerifySecret("valor", "")
	if err == nil {
		t.Fatal("esperado erro para segredo não configurado")
	}
}

func TestVerifySecret_MissingHeader(t *testing.T) {
	err := documenso.VerifySecret("", "my-secret")
	if err == nil {
		t.Fatal("esperado erro para header ausente")
	}
}

func TestToClicksignPayload_DocumentCompleted(t *testing.T) {
	payload := &documenso.WebhookPayload{
		Event:     documenso.WebhookEventDocumentCompleted,
		CreatedAt: time.Now(),
		WebhookID: "wh-123",
		Data: documenso.WebhookData{
			ID:                42,
			Status:            documenso.DocumentStatusCompleted,
			SignedDocumentURL: "https://cdn.documenso.com/signed/42.pdf",
		},
	}

	cs, err := documenso.ToClicksignPayload(payload)
	if err != nil {
		t.Fatalf("ToClicksignPayload: %v", err)
	}
	if cs.Event.Name != "auto_close" {
		t.Errorf("Event.Name esperado=auto_close, got=%s", cs.Event.Name)
	}
	if cs.Document == nil || cs.Document.SignedFileURL == "" {
		t.Error("Document.SignedFileURL deve estar preenchido em document.completed")
	}
}

func TestToClicksignPayload_DocumentSigned(t *testing.T) {
	now := time.Now()
	// RawRecipient aceita tanto objeto único quanto array; testamos objeto único aqui.
	recipientJSON := jsonBody(t, documenso.RecipientResource{
		ID:       7,
		Name:     "João Silva",
		Email:    "joao@exemplo.com",
		Status:   documenso.RecipientStatusSigned,
		SignedAt: &now,
	})
	payload := &documenso.WebhookPayload{
		Event:     documenso.WebhookEventDocumentSigned,
		CreatedAt: time.Now(),
		WebhookID: "wh-456",
		Data: documenso.WebhookData{
			ID:           42,
			Status:       documenso.DocumentStatusPending,
			RawRecipient: recipientJSON,
		},
	}

	cs, err := documenso.ToClicksignPayload(payload)
	if err != nil {
		t.Fatalf("ToClicksignPayload: %v", err)
	}
	if cs.Event.Name != "sign" {
		t.Errorf("Event.Name esperado=sign, got=%s", cs.Event.Name)
	}
	if cs.Signer == nil {
		t.Fatal("Signer deve estar preenchido em document.signed")
	}
	if cs.Signer.Key != "7" {
		t.Errorf("Signer.Key esperado=7, got=%s", cs.Signer.Key)
	}
}

func TestToClicksignPayload_UnknownEvent(t *testing.T) {
	payload := &documenso.WebhookPayload{
		Event: "unknown.event.type",
	}
	_, err := documenso.ToClicksignPayload(payload)
	if err == nil {
		t.Fatal("esperado erro para evento desconhecido")
	}
}

// ─── Verificação de interface em tempo de compilação ─────────────────────────

// Garante que *documenso.Client satisfaz clicksign.API.
// Se alguém mudar a interface, o build falha aqui (extra safety além de var _ no client.go).
func TestClientImplementsAPI(t *testing.T) {
	var _ clicksign.API = (*documenso.Client)(nil)
}
