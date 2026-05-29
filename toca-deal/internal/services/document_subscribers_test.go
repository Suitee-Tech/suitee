package services_test

import (
	"context"
	"testing"

	pkgevents "github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	service "github.com/oginoino/toca/toca-deal/internal/services"
	"github.com/stretchr/testify/assert"
)

// reuses fakeDocumentRepo + fakeStorage from document_service_signed_pdf_test.go

func TestInspectionCompletedDocumentHandler_CreatesLaudo(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{})
	handler := service.NewInspectionCompletedDocumentHandler(docs)

	evt := contracts.InspectionCompletedEvent{
		Data: contracts.InspectionCompletedEventPayload{
			InspectionID: "insp-1",
			TenantID:     "tenant-1",
			ContractID:   "contract-1",
			Type:         "ENTRY",
			ReportURL:    "https://docs.example/laudo.pdf",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))

	if assert.Len(t, repo.creates, 1) {
		d := repo.creates[0]
		assert.Equal(t, document.CategoryLaudo, d.Category)
		assert.Equal(t, document.EntityInspection, d.EntityType)
		assert.Equal(t, "insp-1", d.EntityID)
		assert.Equal(t, "contract-1", d.ContractID)
		assert.Equal(t, "https://docs.example/laudo.pdf", d.FileURL)
		assert.Equal(t, document.SourceOps, d.Source)
	}
}

func TestInspectionCompletedDocumentHandler_Idempotent(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{})
	handler := service.NewInspectionCompletedDocumentHandler(docs)

	evt := contracts.InspectionCompletedEvent{
		Data: contracts.InspectionCompletedEventPayload{
			InspectionID: "insp-1",
			TenantID:     "tenant-1",
			ContractID:   "contract-1",
			Type:         "EXIT",
			ReportURL:    "https://docs.example/laudo-saida.pdf",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	assert.NoError(t, handler(context.Background(), evt))
	assert.Len(t, repo.creates, 1, "second delivery must no-op")
}

func TestInspectionCompletedDocumentHandler_NoReportURL_NoCreate(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{})
	handler := service.NewInspectionCompletedDocumentHandler(docs)

	evt := contracts.InspectionCompletedEvent{
		Data: contracts.InspectionCompletedEventPayload{
			InspectionID: "insp-1",
			TenantID:     "tenant-1",
			ContractID:   "contract-1",
			Type:         "ENTRY",
			ReportURL:    "",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	assert.Empty(t, repo.creates)
}

// stubAttachmentLookup returns canned attachments for ticket->ticket testing.
type stubAttachmentLookup struct {
	byTicket map[string][]string
	err      error
}

func (s *stubAttachmentLookup) GetAttachments(_ context.Context, _, ticketID string) ([]string, error) {
	if s.err != nil {
		return nil, s.err
	}
	return s.byTicket[ticketID], nil
}

func TestMaintenanceCompletedDocumentHandler_OneDocumentPerAttachment(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{})
	lookup := &stubAttachmentLookup{
		byTicket: map[string][]string{
			"ticket-7": {"https://photos.example/before.jpg", "https://photos.example/after.jpg"},
		},
	}
	handler := service.NewMaintenanceCompletedDocumentHandler(docs, lookup)

	evt := contracts.MaintenanceCompletedEvent{
		Data: contracts.MaintenanceCompletedEventPayload{
			TicketID:   "ticket-7",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   "hidraulica",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	if assert.Len(t, repo.creates, 2) {
		for _, d := range repo.creates {
			assert.Equal(t, document.CategoryComprovante, d.Category)
			assert.Equal(t, document.EntityType("maintenance"), d.EntityType)
			assert.Equal(t, "ticket-7", d.EntityID)
		}
	}
}

func TestMaintenanceCompletedDocumentHandler_NoLookup_AcksAndSkips(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{})
	handler := service.NewMaintenanceCompletedDocumentHandler(docs, nil)

	evt := contracts.MaintenanceCompletedEvent{
		Data: contracts.MaintenanceCompletedEventPayload{
			TicketID:   "ticket-7",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	assert.Empty(t, repo.creates)
}

func TestMaintenanceCompletedDocumentHandler_NoAttachments_NoCreate(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{})
	lookup := &stubAttachmentLookup{byTicket: map[string][]string{"ticket-7": nil}}
	handler := service.NewMaintenanceCompletedDocumentHandler(docs, lookup)

	evt := contracts.MaintenanceCompletedEvent{
		Data: contracts.MaintenanceCompletedEventPayload{
			TicketID:   "ticket-7",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	assert.Empty(t, repo.creates)
}

func TestMaintenanceCompletedDocumentHandler_Idempotent(t *testing.T) {
	repo := &fakeDocumentRepo{}
	docs := service.NewDocumentService(repo, &fakeStorage{})
	lookup := &stubAttachmentLookup{
		byTicket: map[string][]string{"ticket-9": {"https://photos.example/A.png"}},
	}
	handler := service.NewMaintenanceCompletedDocumentHandler(docs, lookup)

	evt := contracts.MaintenanceCompletedEvent{
		Data: contracts.MaintenanceCompletedEventPayload{
			TicketID:   "ticket-9",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	assert.NoError(t, handler(context.Background(), evt))
	assert.Len(t, repo.creates, 1, "second delivery must dedupe")
}

func TestReclassifyContractAsAmendment(t *testing.T) {
	repo := &fakeDocumentRepo{}
	// Seed a "contrato" document linked to the contract.
	repo.docs = []*document.Document{
		{
			ID:         "doc-1",
			TenantID:   "tenant-1",
			ContractID: "contract-1",
			Category:   document.CategoryContrato,
			Status:     document.StatusAssinado,
		},
	}
	docs := service.NewDocumentService(repo, &fakeStorage{})

	assert.NoError(t, docs.ReclassifyContractAsAmendment(context.Background(), "tenant-1", "contract-1"))
	assert.Len(t, repo.updates, 1)
	assert.Equal(t, document.CategoryAditivo, repo.updates[0].Category)
}

// Compile-time check that the dummy event type satisfies events.Event.
var _ pkgevents.Event = contracts.InspectionCompletedEvent{}
var _ pkgevents.Event = contracts.MaintenanceCompletedEvent{}
