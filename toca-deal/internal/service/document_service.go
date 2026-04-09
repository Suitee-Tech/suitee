package service

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

const documentBucket = "toca-documents"

type DocumentService struct {
	repo    document.RepositoryInterface
	storage storage.Service
}

func NewDocumentService(repo document.RepositoryInterface, storageService storage.Service) *DocumentService {
	return &DocumentService{
		repo:    repo,
		storage: storageService,
	}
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
	// Preserve contract linkage
	if d.ContractID == "" {
		d.ContractID = existing.ContractID
	}
	if d.EntityID == "" {
		d.EntityID = existing.EntityID
		d.EntityType = existing.EntityType
	}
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

func (s *DocumentService) GetDownloadURL(ctx context.Context, id, tenantID string) (string, error) {
	doc, err := s.GetByID(ctx, id)
	if err != nil {
		return "", err
	}
	if doc.TenantID != tenantID {
		return "", fmt.Errorf("access denied")
	}
	if doc.StorageKey == "" {
		return "", fmt.Errorf("document has no file uploaded")
	}
	return s.storage.GetPresignedURL(ctx, documentBucket, doc.StorageKey, 15*time.Minute)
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
