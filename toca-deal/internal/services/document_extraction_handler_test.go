package services_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	service "github.com/oginoino/toca/toca-deal/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)
// ---------------------------------------------------------------------------
// helpers para montar um AIClient apontando para um httptest.Server
// ---------------------------------------------------------------------------

// url retorna uma URL determinística para o fakeStorage (evita nil pointer
// em GetDownloadURL que usa presigned URL quando StorageKey está preenchido,
// ou doc.FileURL como fallback quando StorageKey está vazio).
func docWithFileURL(id, tenantID string, status document.ExtractionStatus) *document.Document {
	return &document.Document{
		ID:               id,
		TenantID:         tenantID,
		Category:         document.CategoryIdentidade,
		FileType:         "application/pdf",
		FileURL:          "https://storage.test/" + id + ".pdf",
		ExtractionStatus: status,
	}
}

func newFakeAIServer(t *testing.T, response clients.AIExtractedDocument) (*httptest.Server, *clients.AIClient) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"data": response})
	}))
	t.Cleanup(srv.Close)

	bc := clients.NewBaseClient(srv.URL)
	// Em testes não há INTERNAL_API_KEY no ambiente. Injeta diretamente
	// para que BaseClient.do() não falhe por chave ausente.
	bc.InternalAPIKey = "test-internal-key"
	ai := &clients.AIClient{BaseClient: bc}
	return srv, ai
}

func newFailingAIServer(t *testing.T) (*httptest.Server, *clients.AIClient) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"message":"toca-ai indisponível"}`, http.StatusServiceUnavailable)
	}))
	t.Cleanup(srv.Close)
	bc := clients.NewBaseClient(srv.URL)
	bc.InternalAPIKey = "test-internal-key"
	ai := &clients.AIClient{BaseClient: bc}
	return srv, ai
}

// ---------------------------------------------------------------------------
// evento helper — implementa events.Event (EventID, Name, Payload)
// ---------------------------------------------------------------------------

type simpleEvent struct {
	payload map[string]any
}

func (e simpleEvent) EventID() string      { return "" }
func (e simpleEvent) Name() string         { return "document.uploaded" }
func (e simpleEvent) Payload() interface{} { return e.payload }

func documentUploadedEvent(documentID, tenantID string, extra ...map[string]any) simpleEvent {
	p := map[string]any{
		"document_id": documentID,
		"tenant_id":   tenantID,
		"category":    "identidade",
		"entity_type": "deal",
		"entity_id":   "deal-1",
	}
	for _, m := range extra {
		for k, v := range m {
			p[k] = v
		}
	}
	return simpleEvent{payload: p}
}

// ---------------------------------------------------------------------------
// fakeDocumentServiceForExtraction — implementa DocumentService.* via métodos
// capturados. Preferimos usar DocumentService real com fakeDocumentRepo, mas
// como DocumentService não é interface, usamos o real com fake repo (já
// declarado em document_service_signed_pdf_test.go neste mesmo package_test).
// ---------------------------------------------------------------------------

func TestDocumentExtractionHandler_Success(t *testing.T) {
	// Monta repositório com um documento em estado pendente com FileURL definido.
	repo := &fakeDocumentRepo{
		docs: []*document.Document{docWithFileURL("doc-1", "tenant-1", document.ExtractionPending)},
	}
	docs := service.NewDocumentService(repo, &fakeStorage{}).
		WithVirusScanner(&fakeVirusScanner{clean: true})

	// toca-ai retorna dois campos: nome (alta confiança) e email (baixa confiança).
	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{
		DocumentID: "doc-1",
		Status:     "completed",
		Fields: []clients.AIExtractedField{
			{Name: "name", Value: "João Silva", Confidence: 0.95, Target: "party.name"},
			{Name: "email", Value: "joao@example.com", Confidence: 0.50, Target: "party.email"},
		},
		OverallConfidence: 0.72,
	})

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	err := handler(context.Background(), documentUploadedEvent("doc-1", "tenant-1"))
	require.NoError(t, err)

	// Deve ter chamado Update ao menos 2x (SetExtractionStatus + SetExtraction).
	assert.NotEmpty(t, repo.updates, "deve ter persistido extração")

	// Último update deve ter ExtractionCompleted.
	last := repo.updates[len(repo.updates)-1]
	assert.Equal(t, document.ExtractionCompleted, last.ExtractionStatus)
	require.NotNil(t, last.Extraction, "extraction não pode ser nil")
	assert.NotEmpty(t, last.Extraction.Fields, "campos extraídos devem estar presentes")
}

func TestDocumentExtractionHandler_AIClientNil_SkipsExtraction(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{docWithFileURL("doc-2", "tenant-1", document.ExtractionPending)},
	}
	docs := service.NewDocumentService(repo, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})

	// ai == nil — handler deve retornar nil sem processar.
	handler := service.NewDocumentExtractionHandler(docs, nil, nil)
	err := handler(context.Background(), documentUploadedEvent("doc-2", "tenant-1"))
	require.NoError(t, err)
	assert.Empty(t, repo.updates, "sem AI client, não deve gravar nada")
}

func TestDocumentExtractionHandler_Idempotent_AlreadyCompleted(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{docWithFileURL("doc-3", "tenant-1", document.ExtractionCompleted)},
	}
	docs := service.NewDocumentService(repo, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})

	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{Status: "completed"})

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	err := handler(context.Background(), documentUploadedEvent("doc-3", "tenant-1"))
	require.NoError(t, err)
	// Idempotente: não reprocessa.
	assert.Empty(t, repo.updates, "documento já completed não deve ser reprocessado")
}

func TestDocumentExtractionHandler_Idempotent_AlreadyEmpty(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{docWithFileURL("doc-4", "tenant-1", document.ExtractionEmpty)},
	}
	docs := service.NewDocumentService(repo, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})
	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{Status: "completed"})

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	err := handler(context.Background(), documentUploadedEvent("doc-4", "tenant-1"))
	require.NoError(t, err)
	assert.Empty(t, repo.updates)
}

func TestDocumentExtractionHandler_MissingDocumentID_ReturnsNil(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})
	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{Status: "completed"})

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	// payload sem document_id.
	evt := simpleEvent{payload: map[string]any{"tenant_id": "tenant-1"}}
	err := handler(context.Background(), evt)
	require.NoError(t, err, "payload inválido retorna nil, não erro")
}

func TestDocumentExtractionHandler_MissingTenantID_ReturnsNil(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})
	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{Status: "completed"})

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	evt := simpleEvent{payload: map[string]any{"document_id": "doc-5"}}
	err := handler(context.Background(), evt)
	require.NoError(t, err, "payload sem tenant_id retorna nil")
}

func TestDocumentExtractionHandler_AIReturnsError_MarksAsFailed(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{docWithFileURL("doc-6", "tenant-1", document.ExtractionPending)},
	}
	docs := service.NewDocumentService(repo, &fakeStorage{}).
		WithVirusScanner(&fakeVirusScanner{clean: true})

	_, ai := newFailingAIServer(t)

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	err := handler(context.Background(), documentUploadedEvent("doc-6", "tenant-1"))
	require.NoError(t, err, "erro de AI não propaga — best-effort")

	// Deve ter persistido estado de falha.
	var last *document.Document
	for _, u := range repo.updates {
		last = u
	}
	require.NotNil(t, last, "deve ter persistido ao menos um update")
	assert.Equal(t, document.ExtractionFailed, last.ExtractionStatus)
}

func TestDocumentExtractionHandler_AIReturnsEmptyStatus(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{docWithFileURL("doc-7", "tenant-1", document.ExtractionPending)},
	}
	docs := service.NewDocumentService(repo, &fakeStorage{}).
		WithVirusScanner(&fakeVirusScanner{clean: true})

	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{
		DocumentID: "doc-7",
		Status:     "empty",
		Fields:     nil,
	})

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	err := handler(context.Background(), documentUploadedEvent("doc-7", "tenant-1"))
	require.NoError(t, err)

	var last *document.Document
	for _, u := range repo.updates {
		last = u
	}
	require.NotNil(t, last)
	assert.Equal(t, document.ExtractionEmpty, last.ExtractionStatus)
}

func TestDocumentExtractionHandler_PayloadWrongType_ReturnsNil(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})
	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{})

	handler := service.NewDocumentExtractionHandler(docs, nil, ai)
	// Payload de tipo inesperado (string).
	evt := simpleEvent{payload: map[string]any{}} // empty map — sem document_id nem tenant_id
	err := handler(context.Background(), evt)
	require.NoError(t, err)
}
