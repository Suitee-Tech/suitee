package service_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	"github.com/oginoino/toca/toca-deal/internal/service"
)

// fakeDocumentRepo collects the documents passed to Update so tests can
// assert on what was persisted. Other methods return zero values; tests
// using them populate `docs` directly.
type fakeDocumentRepo struct {
	docs    []*document.Document
	updates []*document.Document
	creates []*document.Document
}

func (r *fakeDocumentRepo) Create(_ context.Context, d *document.Document) error {
	r.creates = append(r.creates, d)
	r.docs = append(r.docs, d)
	return nil
}
func (r *fakeDocumentRepo) GetByID(_ context.Context, id string) (*document.Document, error) {
	for _, d := range r.docs {
		if d.ID == id {
			return d, nil
		}
	}
	return nil, nil
}
func (r *fakeDocumentRepo) Update(_ context.Context, d *document.Document) error {
	r.updates = append(r.updates, d)
	for i, x := range r.docs {
		if x.ID == d.ID {
			r.docs[i] = d
		}
	}
	return nil
}
func (r *fakeDocumentRepo) Delete(_ context.Context, _, _ string) error { return nil }
func (r *fakeDocumentRepo) ListByContract(_ context.Context, contractID, tenantID string) ([]*document.Document, error) {
	var out []*document.Document
	for _, d := range r.docs {
		if d.ContractID == contractID && d.TenantID == tenantID {
			out = append(out, d)
		}
	}
	return out, nil
}
func (r *fakeDocumentRepo) ListByEntity(_ context.Context, _ string, _ document.EntityType, _ string) ([]*document.Document, error) {
	return nil, nil
}
func (r *fakeDocumentRepo) List(_ context.Context, _ string, _ document.ListFilters) ([]*document.Document, int64, error) {
	return nil, 0, nil
}
func (r *fakeDocumentRepo) Search(_ context.Context, _, _ string, _, _ int64) ([]*document.Document, int64, error) {
	return nil, 0, nil
}
func (r *fakeDocumentRepo) DistinctTags(_ context.Context, _ string) ([]string, error) {
	return nil, nil
}

// fakeStorage captures Upload bytes and returns a deterministic URL so the
// test can verify the wiring without touching a real backend.
type fakeStorage struct {
	uploaded     []byte
	uploadKey    string
	uploadCalls  int
	presignCalls int
	uploadErr    error
}

func (s *fakeStorage) Upload(_ context.Context, _, filename, _ string, content io.Reader) (string, error) {
	s.uploadCalls++
	if s.uploadErr != nil {
		return "", s.uploadErr
	}
	data, err := io.ReadAll(content)
	if err != nil {
		return "", err
	}
	s.uploaded = data
	s.uploadKey = filename
	return "http://fake-storage/" + filename, nil
}
func (s *fakeStorage) Delete(_ context.Context, _, _ string) error { return nil }
func (s *fakeStorage) GetURL(_, filename string) string            { return "http://fake-storage/" + filename }
func (s *fakeStorage) GetPresignedURL(_ context.Context, _, filename string, _ time.Duration) (string, error) {
	s.presignCalls++
	return "http://fake-storage/presigned/" + filename, nil
}
func (s *fakeStorage) GetPresignedPutURL(_ context.Context, _, _ string, _ time.Duration) (string, error) {
	return "", nil
}
func (s *fakeStorage) IsPrivate(_ string) bool { return true }

func TestPersistSignedContractPDF_DownloadsAndStores(t *testing.T) {
	pdfBody := []byte("%PDF-1.4 fake signed contract")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = w.Write(pdfBody)
	}))
	defer srv.Close()

	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
			Status:     document.StatusRascunho,
			Name:       "Contrato deal-42",
		}},
	}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor)

	if err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-1", srv.URL); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if stor.uploadCalls != 1 {
		t.Errorf("Upload calls = %d, want 1", stor.uploadCalls)
	}
	if string(stor.uploaded) != string(pdfBody) {
		t.Errorf("uploaded body mismatch: got %q want %q", string(stor.uploaded), string(pdfBody))
	}
	got := repo.docs[0]
	if got.StorageKey == "" || got.FileURL == "" {
		t.Errorf("expected StorageKey and FileURL to be set, got %+v", got)
	}
	if got.Status != document.StatusAssinado {
		t.Errorf("status = %s, want assinado", got.Status)
	}
	if !strings.Contains(strings.ToLower(got.Name), "assinado") {
		t.Errorf("expected name to contain 'assinado', got %q", got.Name)
	}
}

func TestPersistSignedContractPDF_IdempotentOnStorageKey(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		t.Errorf("HTTP should not be hit when StorageKey is already set")
		w.WriteHeader(500)
	}))
	defer srv.Close()

	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
			Status:     document.StatusAssinado,
			StorageKey: "already/uploaded.pdf",
			FileURL:    "http://fake-storage/already/uploaded.pdf",
		}},
	}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor)

	if err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-1", srv.URL); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if stor.uploadCalls != 0 {
		t.Errorf("Upload should not be called on idempotent re-run, got %d calls", stor.uploadCalls)
	}
}

func TestPersistSignedContractPDF_AutoCreatesPlaceholder(t *testing.T) {
	pdfBody := []byte("%PDF-1.4 signed")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(pdfBody)
	}))
	defer srv.Close()

	repo := &fakeDocumentRepo{}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor)

	if err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-1", srv.URL); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(repo.creates) != 1 {
		t.Fatalf("expected placeholder Document creation, got %d creates", len(repo.creates))
	}
	if repo.creates[0].Category != document.CategoryContrato {
		t.Errorf("expected placeholder category=contrato, got %s", repo.creates[0].Category)
	}
	if stor.uploadCalls != 1 {
		t.Errorf("expected Upload to run after placeholder created, got %d", stor.uploadCalls)
	}
}

func TestPersistSignedContractPDF_HTTPErrorPropagates(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer srv.Close()

	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
			Status:     document.StatusRascunho,
		}},
	}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor)

	err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-1", srv.URL)
	if err == nil {
		t.Fatalf("expected error from 500 response")
	}
	if stor.uploadCalls != 0 {
		t.Errorf("Upload should not be called when download failed")
	}
}

func TestPersistSignedContractPDF_StorageUploadErrorPropagates(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("pdf"))
	}))
	defer srv.Close()

	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
		}},
	}
	stor := &fakeStorage{uploadErr: errors.New("minio down")}
	svc := service.NewDocumentService(repo, stor)

	if err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-1", srv.URL); err == nil {
		t.Fatalf("expected error when storage upload fails")
	}
}

func TestPersistSignedContractPDF_EmptySourceURLNoOp(t *testing.T) {
	repo := &fakeDocumentRepo{}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor)

	if err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-1", ""); err != nil {
		t.Fatalf("empty URL should be a no-op, got %v", err)
	}
	if stor.uploadCalls != 0 || len(repo.creates) != 0 {
		t.Errorf("no calls expected for empty URL, got upload=%d creates=%d", stor.uploadCalls, len(repo.creates))
	}
}

func TestGetSignedFileURL_ReturnsPresignedWhenStored(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
			StorageKey: "tenant-1/contrato/abc.pdf",
		}},
	}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor)

	url, err := svc.GetSignedFileURL(context.Background(), "tenant-1", "contract-1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if url == "" {
		t.Errorf("expected non-empty presigned URL")
	}
	if stor.presignCalls != 1 {
		t.Errorf("GetPresignedURL calls = %d, want 1", stor.presignCalls)
	}
}

func TestNewSignedPDFPersistHandler_CallsPersist(t *testing.T) {
	pdfBody := []byte("%PDF signed via handler")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(pdfBody)
	}))
	defer srv.Close()

	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
		}},
	}
	stor := &fakeStorage{}
	docs := service.NewDocumentService(repo, stor)

	handler := service.NewSignedPDFPersistHandler(docs)
	evt := stubEvent{
		name: "signature.envelope_finished",
		payload: map[string]interface{}{
			"tenant_id":           "tenant-1",
			"contract_id":         "contract-1",
			"signed_document_url": srv.URL,
		},
	}
	if err := handler(context.Background(), evt); err != nil {
		t.Fatalf("handler error: %v", err)
	}
	if stor.uploadCalls != 1 {
		t.Errorf("expected Upload to be invoked via handler, got %d calls", stor.uploadCalls)
	}
}

func TestNewSignedPDFPersistHandler_MissingFieldsNoOp(t *testing.T) {
	repo := &fakeDocumentRepo{}
	stor := &fakeStorage{}
	docs := service.NewDocumentService(repo, stor)
	handler := service.NewSignedPDFPersistHandler(docs)

	// Missing contract_id: handler logs and returns nil (no redelivery).
	err := handler(context.Background(), stubEvent{
		name: "signature.envelope_finished",
		payload: map[string]interface{}{
			"tenant_id":           "tenant-1",
			"signed_document_url": "http://does-not-matter",
		},
	})
	if err != nil {
		t.Errorf("missing contract_id should not propagate as error (avoid redelivery loop), got %v", err)
	}
	if stor.uploadCalls != 0 {
		t.Errorf("no Upload should occur with missing fields")
	}
}

func TestNewSignedPDFPersistHandler_EmptySignedURLNoOp(t *testing.T) {
	repo := &fakeDocumentRepo{}
	stor := &fakeStorage{}
	docs := service.NewDocumentService(repo, stor)
	handler := service.NewSignedPDFPersistHandler(docs)

	// Clicksign occasionally publishes envelope_finished before the signed
	// file URL is ready. The handler must no-op gracefully.
	err := handler(context.Background(), stubEvent{
		name: "signature.envelope_finished",
		payload: map[string]interface{}{
			"tenant_id":           "tenant-1",
			"contract_id":         "contract-1",
			"signed_document_url": "",
		},
	})
	if err != nil {
		t.Errorf("empty signed URL should be a no-op, got %v", err)
	}
}

func TestGetSignedFileURL_EmptyWhenNoStorageKey(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
			// StorageKey deliberately empty — placeholder document before
			// the signed PDF has been persisted.
		}},
	}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor)

	url, err := svc.GetSignedFileURL(context.Background(), "tenant-1", "contract-1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if url != "" {
		t.Errorf("expected empty URL when StorageKey not set, got %q", url)
	}
	if stor.presignCalls != 0 {
		t.Errorf("GetPresignedURL should not be called when StorageKey empty")
	}
}
