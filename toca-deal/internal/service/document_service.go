package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

const documentBucket = "toca-documents"

// ContractSignedURLLookup is the minimal surface DocumentService needs from
// ContractService to recover the external signed-PDF URL when a Document
// row has no local storage copy yet (the persist subscriber hasn't run yet
// or failed transiently). Wired via SetContractLookup to avoid a circular
// import between the two services.
type ContractSignedURLLookup interface {
	GetSignedDocumentURL(ctx context.Context, tenantID, contractID string) (string, error)
}

type DocumentService struct {
	repo           document.RepositoryInterface
	storage        storage.Service
	contractLookup ContractSignedURLLookup
}

func NewDocumentService(repo document.RepositoryInterface, storageService storage.Service) *DocumentService {
	return &DocumentService{
		repo:    repo,
		storage: storageService,
	}
}

// SetContractLookup attaches the contract-side fallback so GetDownloadURL
// can recover the Clicksign URL when the Supabase copy is still missing.
// Optional — calling code that does not need the fallback (tests, slim
// deployments) can skip the wiring entirely.
func (s *DocumentService) SetContractLookup(lookup ContractSignedURLLookup) {
	s.contractLookup = lookup
}

// ── CRUD ──

func (s *DocumentService) Create(ctx context.Context, d *document.Document) error {
	// Normalize entity linking: if contract_id is set but entity_id is not, auto-link
	if d.ContractID != "" && d.EntityID == "" {
		d.LinkToContract(d.ContractID)
	}
	return s.repo.Create(ctx, d)
}

func (s *DocumentService) GetByID(ctx context.Context, id string) (*document.Document, error) {
	d, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, fmt.Errorf("document not found")
	}
	return d, nil
}

func (s *DocumentService) Update(ctx context.Context, d *document.Document) error {
	existing, err := s.repo.GetByID(ctx, d.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("document not found")
	}
	d.TenantID = existing.TenantID
	d.CreatedAt = existing.CreatedAt
	// Preserve file fields if not changing file
	if d.FileURL == "" {
		d.FileURL = existing.FileURL
	}
	if d.StorageKey == "" {
		d.StorageKey = existing.StorageKey
	}
	if d.FileSize == 0 {
		d.FileSize = existing.FileSize
	}
	if d.FileType == "" {
		d.FileType = existing.FileType
	}
	// Preserve UploadedBy / UploadDate on metadata-only edits (rename, tag,
	// notes). Without this guard, a partial PUT zeroes the provenance stamp.
	if d.UploadedBy == "" {
		d.UploadedBy = existing.UploadedBy
	}
	if d.UploadDate.IsZero() {
		d.UploadDate = existing.UploadDate
	}
	// Preserve contract linkage
	if d.ContractID == "" {
		d.ContractID = existing.ContractID
	}
	if d.EntityID == "" {
		d.EntityID = existing.EntityID
		d.EntityType = existing.EntityType
	}
	d.UpdatedAt = time.Now()
	return s.repo.Update(ctx, d)
}

func (s *DocumentService) Delete(ctx context.Context, id, tenantID string) error {
	// Delete the file from storage if it exists
	doc, err := s.repo.GetByID(ctx, id)
	if err == nil && doc != nil && doc.StorageKey != "" && s.storage != nil {
		_ = s.storage.Delete(ctx, documentBucket, doc.StorageKey)
	}
	return s.repo.Delete(ctx, id, tenantID)
}

// ── File Upload ──

func (s *DocumentService) Upload(ctx context.Context, d *document.Document, filename, contentType string, size int64, content io.Reader) error {
	if s.storage == nil {
		return fmt.Errorf("storage service not configured")
	}

	// Generate a unique storage key: tenant/category/uuid_filename
	ext := filepath.Ext(filename)
	sanitized := strings.ReplaceAll(strings.TrimSuffix(filename, ext), " ", "_")
	storageKey := fmt.Sprintf("%s/%s/%s_%s%s", d.TenantID, d.Category, uuid.New().String()[:8], sanitized, ext)

	url, err := s.storage.Upload(ctx, documentBucket, storageKey, contentType, content)
	if err != nil {
		return fmt.Errorf("failed to upload file: %w", err)
	}

	d.FileURL = url
	d.StorageKey = storageKey
	d.FileType = contentType
	d.FileSize = size
	d.UploadDate = time.Now()
	d.UpdatedAt = time.Now()

	return nil
}

// GetFileURL returns the file URL for a document
func (s *DocumentService) GetFileURL(ctx context.Context, id string) (string, error) {
	doc, err := s.GetByID(ctx, id)
	if err != nil {
		return "", err
	}
	if doc.FileURL == "" {
		return "", fmt.Errorf("document has no file uploaded")
	}
	return doc.FileURL, nil
}

// GetFileContent returns the raw bytes plus the document metadata, used by
// the internal cross-service endpoint that lets toca-signature attach a
// stored Document to a Clicksign envelope. Tenant verification is the
// caller's responsibility — we only enforce that the file exists.
//
// The lookup prefers the local on-disk path (dev) and falls back to a
// regular HTTP GET against the FileURL (S3/Supabase). Network failures here
// surface to the caller; we don't try to recover by re-uploading from
// Clicksign.
func (s *DocumentService) GetFileContent(ctx context.Context, id string) (*document.Document, []byte, error) {
	doc, err := s.GetByID(ctx, id)
	if err != nil {
		return nil, nil, err
	}
	if doc.FileURL == "" {
		return doc, nil, fmt.Errorf("document has no file uploaded")
	}

	// Local-storage fast path: mirrors DocumentHandler.Download.
	if strings.Contains(doc.FileURL, "/uploads/") {
		parts := strings.Split(doc.FileURL, "/uploads/")
		if len(parts) == 2 {
			base := os.Getenv("STORAGE_DIR")
			if base == "" {
				base = "/uploads"
			}
			localPath := filepath.Join(base, parts[1])
			if info, err := os.Stat(localPath); err == nil && !info.IsDir() {
				content, err := os.ReadFile(localPath)
				if err != nil {
					return doc, nil, fmt.Errorf("read local file: %w", err)
				}
				return doc, content, nil
			}
		}
	}

	// Remote URL — issue a plain HTTP GET. Anything backing S3/Supabase
	// must accept anonymous reads or expose a public-read URL; presigned
	// links are handled by GetDownloadURL, not this code path.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, doc.FileURL, nil)
	if err != nil {
		return doc, nil, fmt.Errorf("build request: %w", err)
	}
	httpClient := &http.Client{Timeout: 10 * time.Second}
	resp, err := httpClient.Do(req)
	if err != nil {
		return doc, nil, fmt.Errorf("fetch document: %w", err)
	}
	defer drainAndClose(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return doc, nil, fmt.Errorf("fetch document: status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return doc, nil, fmt.Errorf("read body: %w", err)
	}
	return doc, body, nil
}

// drainAndClose drains the response body (so the underlying TCP connection
// can be returned to the pool for keep-alive reuse) and closes it. Using
// plain `defer resp.Body.Close()` without draining leaks idle TCP sockets
// on error paths — under load that exhausts file descriptors and stalls
// downstream HTTP calls from the same process.
func drainAndClose(body io.ReadCloser) {
	if body == nil {
		return
	}
	_, _ = io.Copy(io.Discard, body)
	_ = body.Close()
}

func (s *DocumentService) GetDownloadURL(ctx context.Context, id, tenantID string) (string, error) {
	doc, err := s.GetByID(ctx, id)
	if err != nil {
		return "", err
	}
	if doc.TenantID != tenantID {
		return "", fmt.Errorf("access denied")
	}
	if doc.StorageKey != "" {
		return s.storage.GetPresignedURL(ctx, documentBucket, doc.StorageKey, 15*time.Minute)
	}

	// No local copy yet. For contract-linked documents we can fall back to
	// the Clicksign signed-PDF URL stored on the Contract — that URL is
	// what triggered PersistSignedContractPDF in the first place, so it's
	// guaranteed to point to a real file. We try the persist on demand so
	// the next fetch hits Supabase instead of round-tripping Clicksign.
	if doc.ContractID != "" && s.contractLookup != nil {
		externalURL, _ := s.contractLookup.GetSignedDocumentURL(ctx, tenantID, doc.ContractID)
		if externalURL != "" {
			// Best-effort persist. If it succeeds the next call lands on
			// the Supabase path above. If it fails we still have the
			// Clicksign URL to hand back below.
			if err := s.PersistSignedContractPDF(ctx, tenantID, doc.ContractID, externalURL); err == nil {
				if fresh, ferr := s.repo.GetByID(ctx, id); ferr == nil && fresh != nil && fresh.StorageKey != "" {
					return s.storage.GetPresignedURL(ctx, documentBucket, fresh.StorageKey, 15*time.Minute)
				}
			}
			return externalURL, nil
		}
	}
	return "", fmt.Errorf("document has no file uploaded")
}

// ── Signature sync ──

// SyncFromContractStatus propagates a contract.Status change onto every
// Document linked to that contract. The Central de Documentos page filters
// by Document.Status (rascunho/pendente_assinatura/parcialmente_assinado/
// assinado/...), so without this hook a contract that gets signed via
// Clicksign would still show "Rascunho" or "Pendente" in the documents
// view — the same drift we fixed between contract.Status and
// contract.Signatories[].Status.
//
// Idempotent and best-effort: failures on individual documents are logged
// but don't abort the rest. Returns the count of documents updated.
func (s *DocumentService) SyncFromContractStatus(ctx context.Context, tenantID, contractID, contractStatus string) (int, error) {
	docs, err := s.repo.ListByContract(ctx, contractID, tenantID)
	if err != nil {
		return 0, err
	}
	target := documentStatusForContract(contractStatus)
	if target == "" {
		return 0, nil // not a status we mirror
	}
	updated := 0
	for _, d := range docs {
		if d.Status == target {
			continue
		}
		d.Status = target
		d.UpdatedAt = time.Now()
		if err := s.repo.Update(ctx, d); err != nil {
			// Don't abort — sync should be best-effort across documents.
			continue
		}
		updated++
	}
	return updated, nil
}

// EnsureForContract creates a placeholder Document tied to a contract when
// none exists yet. Idempotent: re-running is a no-op once the placeholder
// (or any operator-uploaded document) is already linked. Used by
// ContractService.CreateContract so the Central de Documentos always shows
// contracts even before the operator uploads a file.
//
// uploadedBy stamps the actor that triggered the placeholder creation —
// typically the operator's user id from the request context, or "system"
// when called from a webhook recovery path. Without this stamp the
// Central de Documentos rendered "Enviado por: undefined" because the
// frontend has nothing to fall back to.
//
// FileType is pre-set to the DOCX mime since the contract draft is always
// generated from a .docx template; it will be overwritten by Upload() when
// the actual bytes land (and again when PersistSignedContractPDF replaces
// the draft with the signed PDF).
func (s *DocumentService) EnsureForContract(ctx context.Context, tenantID, contractID, dealID, name, uploadedBy string) error {
	if contractID == "" || tenantID == "" {
		return nil
	}
	existing, err := s.repo.ListByContract(ctx, contractID, tenantID)
	if err != nil {
		return err
	}
	if len(existing) > 0 {
		return nil
	}
	_ = dealID // reserved for future use — Document has no first-class deal id field today
	if uploadedBy == "" {
		uploadedBy = "system"
	}
	now := time.Now()
	d := &document.Document{
		ID:         uuid.NewString(),
		TenantID:   tenantID,
		Name:       name,
		Category:   document.CategoryContrato,
		Status:     document.StatusRascunho,
		Source:     document.SourceDeal,
		ContractID: contractID,
		EntityID:   contractID,
		EntityType: document.EntityContract,
		FileType:   "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		UploadedBy: uploadedBy,
		UploadDate: now,
		Signers:    []document.DocumentSigner{},
		Tags:       []string{},
		Version:    1,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
	return s.repo.Create(ctx, d)
}

// UploadDocxForContract persists the contract's DOCX bytes to MinIO and
// updates the linked Document row so the Central de Documentos surfaces a
// downloadable draft (file_size, file_url, file_type) instead of the empty
// placeholder. Called from ContractService.CreateContract / UpdateContract
// whenever contract.Content is populated by the operator.
//
// Idempotent on content hash: a SHA-256 of the bytes is embedded in the
// storage key, so retries with the same content skip the upload. Skipped
// outright once the document has crossed into pendente_assinatura /
// assinado — at that point the signed PDF (or the canonical envelope at
// Clicksign) is the source of truth, not the draft.
func (s *DocumentService) UploadDocxForContract(ctx context.Context, tenantID, contractID string, docxBytes []byte, uploadedBy string) error {
	if len(docxBytes) == 0 || tenantID == "" || contractID == "" {
		return nil
	}
	if s.storage == nil {
		return fmt.Errorf("storage service not configured")
	}

	docs, err := s.repo.ListByContract(ctx, contractID, tenantID)
	if err != nil {
		return fmt.Errorf("list documents for contract %s: %w", contractID, err)
	}
	var d *document.Document
	for _, x := range docs {
		if x.Category == document.CategoryContrato {
			d = x
			break
		}
	}
	if d == nil {
		name := fmt.Sprintf("Contrato %s", contractID)
		if err := s.EnsureForContract(ctx, tenantID, contractID, "", name, uploadedBy); err != nil {
			return fmt.Errorf("ensure document for contract %s: %w", contractID, err)
		}
		docs, err = s.repo.ListByContract(ctx, contractID, tenantID)
		if err != nil {
			return fmt.Errorf("re-list documents for contract %s: %w", contractID, err)
		}
		for _, x := range docs {
			if x.Category == document.CategoryContrato {
				d = x
				break
			}
		}
		if d == nil {
			return fmt.Errorf("contract document missing after EnsureForContract for %s", contractID)
		}
	}

	// Once the envelope is in flight or signed, the DOCX is no longer the
	// canonical artifact — bail rather than overwrite the signed PDF.
	if d.Status == document.StatusAssinado ||
		d.Status == document.StatusPendenteAssinatura ||
		d.Status == document.StatusParcialmenteAssinado {
		return nil
	}

	sum := sha256.Sum256(docxBytes)
	hash := hex.EncodeToString(sum[:])
	if d.StorageKey != "" && strings.Contains(d.StorageKey, hash[:16]) {
		// Same content already persisted — webhook/handler retry.
		return nil
	}

	if uploadedBy != "" {
		d.UploadedBy = uploadedBy
	}
	filename := fmt.Sprintf("rascunho-%s-%s.docx", contractID, hash[:8])
	contentType := "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

	if err := s.Upload(ctx, d, filename, contentType, int64(len(docxBytes)), bytes.NewReader(docxBytes)); err != nil {
		return fmt.Errorf("upload contract docx: %w", err)
	}
	return s.repo.Update(ctx, d)
}

// PersistSignedContractPDF downloads the signed PDF from the URL Clicksign
// returned on `envelope_finished` and stores it in MinIO via the existing
// Upload pipeline, then writes FileURL/StorageKey back onto the contract's
// Document row so it surfaces in the Central de Documentos with a working
// download. Idempotent: a second invocation with the same source URL is a
// no-op once StorageKey has been populated (RabbitMQ at-least-once delivery
// means retries are expected).
func (s *DocumentService) PersistSignedContractPDF(ctx context.Context, tenantID, contractID, sourceURL string) error {
	if sourceURL == "" || tenantID == "" || contractID == "" {
		return nil
	}
	if s.storage == nil {
		return fmt.Errorf("storage service not configured")
	}

	docs, err := s.repo.ListByContract(ctx, contractID, tenantID)
	if err != nil {
		return fmt.Errorf("list documents for contract %s: %w", contractID, err)
	}
	var d *document.Document
	for _, x := range docs {
		if x.Category == document.CategoryContrato {
			d = x
			break
		}
	}
	if d == nil {
		// Placeholder was never created (createContract path didn't reach
		// EnsureForContract). Create one now so we always have a Document
		// row to attach the file to. "Clicksign" as uploadedBy because the
		// only reason we'd be here is the signed-PDF webhook recovery.
		name := fmt.Sprintf("Contrato %s", contractID)
		if err := s.EnsureForContract(ctx, tenantID, contractID, "", name, "Clicksign"); err != nil {
			return fmt.Errorf("ensure document for contract %s: %w", contractID, err)
		}
		docs, err = s.repo.ListByContract(ctx, contractID, tenantID)
		if err != nil {
			return fmt.Errorf("re-list documents for contract %s: %w", contractID, err)
		}
		for _, x := range docs {
			if x.Category == document.CategoryContrato {
				d = x
				break
			}
		}
		if d == nil {
			return fmt.Errorf("contract document still missing after EnsureForContract for %s", contractID)
		}
	}

	if d.StorageKey != "" {
		// Already persisted — webhook retry. Promote status if it lagged
		// behind, but skip the download.
		if d.Status != document.StatusAssinado {
			d.Status = document.StatusAssinado
			d.UpdatedAt = time.Now()
			return s.repo.Update(ctx, d)
		}
		return nil
	}

	// Short timeout (10s) so a slow/unreachable Clicksign CDN can't pin a
	// RabbitMQ worker for a full minute. Failures fall through to the
	// subscriber's Nack path and land in the DLQ for manual replay — that's
	// cheaper than holding a worker hostage. Previous value was 60s and was
	// observed pinning the deal-side pool when running against a sandbox
	// that couldn't reach the Clicksign signed-PDF host.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURL, nil)
	if err != nil {
		return fmt.Errorf("build request for signed PDF: %w", err)
	}
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("download signed PDF: %w", err)
	}
	defer drainAndClose(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("download signed PDF returned status %d", resp.StatusCode)
	}
	contentType := resp.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/pdf"
	}
	filename := fmt.Sprintf("contrato-assinado-%s.pdf", contractID)

	// Stamp before Upload so the metadata bump uses the Clicksign identity
	// even if Upload's UpdatedAt overwrites our local timestamp.
	d.UploadedBy = "Clicksign"
	if err := s.Upload(ctx, d, filename, contentType, resp.ContentLength, resp.Body); err != nil {
		return fmt.Errorf("upload signed PDF: %w", err)
	}
	d.Status = document.StatusAssinado
	if !strings.Contains(strings.ToLower(d.Name), "assinado") {
		d.Name = fmt.Sprintf("Contrato assinado — %s", strings.TrimPrefix(d.Name, "Contrato "))
	}
	return s.repo.Update(ctx, d)
}

// GetSignedFileURL returns a presigned MinIO URL for the contract's signed
// document when it has been cached locally (StorageKey populated). Returns
// empty string when no local copy exists yet — callers should fall back to
// Contract.SignedDocumentURL (Clicksign's external URL) during the brief
// window between envelope_finished and PersistSignedContractPDF completing.
func (s *DocumentService) GetSignedFileURL(ctx context.Context, tenantID, contractID string) (string, error) {
	if s.storage == nil || tenantID == "" || contractID == "" {
		return "", nil
	}
	docs, err := s.repo.ListByContract(ctx, contractID, tenantID)
	if err != nil {
		return "", err
	}
	for _, d := range docs {
		if d.Category != document.CategoryContrato || d.StorageKey == "" {
			continue
		}
		return s.storage.GetPresignedURL(ctx, documentBucket, d.StorageKey, 15*time.Minute)
	}
	return "", nil
}

// documentStatusForContract maps contract.Status (from toca-deal) into the
// equivalent document.DocumentStatus value. The two enums live in different
// domains and use different vocabularies (English uppercase vs Portuguese
// lowercase) — this is the single place they're bridged.
func documentStatusForContract(s string) document.DocumentStatus {
	switch s {
	case "DRAFT":
		return document.StatusRascunho
	case "PENDING_SIGNATURE":
		return document.StatusPendenteAssinatura
	case "PARTIALLY_SIGNED":
		return document.StatusParcialmenteAssinado
	case "SIGNED", "ACTIVE":
		return document.StatusAssinado
	case "EXPIRED":
		return document.StatusExpirado
	case "TERMINATED":
		return document.StatusCancelado
	}
	return ""
}

// ── Query methods ──

func (s *DocumentService) ListByContract(ctx context.Context, contractID, tenantID string) ([]*document.Document, error) {
	return s.repo.ListByContract(ctx, contractID, tenantID)
}

func (s *DocumentService) ListByEntity(ctx context.Context, entityID string, entityType document.EntityType, tenantID string) ([]*document.Document, error) {
	return s.repo.ListByEntity(ctx, entityID, entityType, tenantID)
}

func (s *DocumentService) List(ctx context.Context, tenantID string, filters document.ListFilters) ([]*document.Document, int64, error) {
	return s.repo.List(ctx, tenantID, filters)
}

func (s *DocumentService) Search(ctx context.Context, tenantID, query string, limit, offset int64) ([]*document.Document, int64, error) {
	return s.repo.Search(ctx, tenantID, query, limit, offset)
}

// ListKnownTags surfaces the distinct set of tag values used inside the
// tenant. Backs the Central de Documentos tag autocomplete + the "Pastas
// relevantes" sidebar.
func (s *DocumentService) ListKnownTags(ctx context.Context, tenantID string) ([]string, error) {
	return s.repo.DistinctTags(ctx, tenantID)
}

// ── Version management ──

func (s *DocumentService) CreateVersion(ctx context.Context, parentID, tenantID string, filename, contentType string, size int64, content io.Reader, uploadedBy string) (*document.Document, error) {
	parent, err := s.GetByID(ctx, parentID)
	if err != nil {
		return nil, fmt.Errorf("parent document not found: %w", err)
	}
	if parent.TenantID != tenantID {
		return nil, fmt.Errorf("access denied")
	}

	// Create a new document as a version of the parent
	newDoc := document.New(parent.Name, parent.Category, contentType, size, uploadedBy, tenantID)
	newDoc.ParentID = parentID
	newDoc.Version = parent.Version + 1
	newDoc.EntityID = parent.EntityID
	newDoc.EntityType = parent.EntityType
	newDoc.ContractID = parent.ContractID
	newDoc.Source = parent.Source
	newDoc.Tags = parent.Tags

	if err := s.Upload(ctx, newDoc, filename, contentType, size, content); err != nil {
		return nil, err
	}
	if err := s.repo.Create(ctx, newDoc); err != nil {
		return nil, err
	}
	return newDoc, nil
}
