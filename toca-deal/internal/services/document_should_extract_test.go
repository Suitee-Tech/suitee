package services

import (
	"context"
	"testing"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

func TestShouldExtract(t *testing.T) {
	cases := []struct {
		name     string
		category document.Category
		fileType string
		want     bool
	}{
		{"identidade pdf", document.CategoryIdentidade, "application/pdf", true},
		{"identidade pdf com parametro", document.CategoryIdentidade, "application/pdf; charset=utf-8", true},
		{"comprovante imagem", document.CategoryComprovante, "image/png", true},
		{"certidao juridica pdf", document.CategoryJuridico, "application/pdf", true},
		{"contrato nao", document.CategoryContrato, "application/pdf", false},
		{"foto nao", document.CategoryFoto, "image/jpeg", false},
		{"identidade docx nao", document.CategoryIdentidade, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			d := &document.Document{Category: tc.category, FileType: tc.fileType}
			if got := shouldExtract(d); got != tc.want {
				t.Fatalf("shouldExtract(%s, %s) = %v, want %v", tc.category, tc.fileType, got, tc.want)
			}
		})
	}

	if shouldExtract(nil) {
		t.Fatal("shouldExtract(nil) = true, want false")
	}
}

type fakePublishDocRepo struct {
	document.RepositoryInterface
	doc     *document.Document
	updated []*document.Document
}

func (r *fakePublishDocRepo) GetByID(_ context.Context, tenantID, id string) (*document.Document, error) {
	if r.doc != nil && r.doc.ID == id && r.doc.TenantID == tenantID {
		return r.doc, nil
	}
	return nil, nil
}

func (r *fakePublishDocRepo) Update(_ context.Context, d *document.Document) error {
	cp := *d
	r.updated = append(r.updated, &cp)
	r.doc = &cp
	return nil
}

func TestPublishUploadedMarksPendingAndEmitsEvent(t *testing.T) {
	doc := &document.Document{
		ID:       "doc-1",
		TenantID: "tenant-1",
		Category: document.CategoryIdentidade,
		FileType: "image/png",
		EntityID: "deal-1",
	}
	repo := &fakePublishDocRepo{doc: doc}
	bus := events.NewInMemoryEventBus()
	var received []string
	if err := bus.Subscribe("document.uploaded", func(_ context.Context, evt events.Event) error {
		received = append(received, evt.Name())
		return nil
	}); err != nil {
		t.Fatalf("Subscribe: %v", err)
	}

	svc := NewDocumentService(repo, nil)
	svc.SetEventBus(bus)

	// Mesmo sem tenant prévio no ctx, PublishUploaded propaga d.TenantID e
	// marca pending antes de emitir document.uploaded.
	svc.PublishUploaded(context.Background(), doc)

	if doc.ExtractionStatus != document.ExtractionPending {
		t.Fatalf("ExtractionStatus = %q, want %q", doc.ExtractionStatus, document.ExtractionPending)
	}
	if len(repo.updated) != 1 || repo.updated[0].ExtractionStatus != document.ExtractionPending {
		t.Fatalf("esperava persistência do status pending antes da fila, updates=%d", len(repo.updated))
	}
	if len(received) != 1 || received[0] != "document.uploaded" {
		t.Fatalf("received = %v, want [document.uploaded]", received)
	}
}
