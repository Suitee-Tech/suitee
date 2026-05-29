package services

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

// NewInspectionCompletedDocumentHandler subscribes the Document layer to
// inspection.completed so a Laudo Document is materialized as soon as the
// vistoria is closed with a report_url. Deterministic id keeps the writer
// idempotent across broker redeliveries.
func NewInspectionCompletedDocumentHandler(docService *DocumentService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payload, err := decodeInspectionCompletedPayload(event)
		if err != nil {
			return err
		}
		if payload.ReportURL == "" || payload.ContractID == "" || payload.TenantID == "" {
			// No laudo URL → no Document worth creating. The contract-side
			// EntryInspectionID handler still fires in inspection_subscribers.go.
			return nil
		}

		id := events.DeriveNotificationID(payload.InspectionID, "document", "laudo")
		typeLabel := inspectionTypeLabel(payload.Type)
		name := fmt.Sprintf("Laudo Vistoria %s — Contrato %s", typeLabel, payload.ContractID)

		// Check for an existing row first so reentries no-op without
		// triggering a unique-constraint error in storage. The repo doesn't
		// expose GetByID with tenant scoping so we filter by entity.
		existing, err := docService.ListByEntity(ctx, payload.InspectionID, document.EntityInspection, payload.TenantID)
		if err == nil {
			for _, d := range existing {
				if d != nil && d.ID == id {
					return nil
				}
			}
		}

		now := time.Now()
		doc := &document.Document{
			ID:                id,
			TenantID:          payload.TenantID,
			Name:              name,
			FileURL:           payload.ReportURL,
			FileType:          "application/pdf",
			Category:          document.CategoryLaudo,
			Status:            document.StatusAssinado,
			EntityID:          payload.InspectionID,
			EntityType:        document.EntityInspection,
			ContractID:        payload.ContractID,
			Source:            document.SourceOps,
			UploadedBy:        "system:toca-ops",
			UploadDate:        now,
			PersistenceStatus: document.PersistencePending,
			Signers:           []document.DocumentSigner{},
			Tags:              []string{"vistoria", strings.ToLower(payload.Type)},
			Version:           1,
			CreatedAt:         now,
			UpdatedAt:         now,
		}
		return docService.Create(ctx, doc)
	}
}

// NewMaintenanceCompletedDocumentHandler creates a Comprovante Document for
// each attachment supplied with a completed maintenance ticket. Empty
// attachment lists ack without creating anything.
func NewMaintenanceCompletedDocumentHandler(docService *DocumentService, maintenanceLookup MaintenanceTicketLookup) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payload, err := decodeMaintenanceCompletedPayloadForDocs(event)
		if err != nil {
			return err
		}
		if payload.ContractID == "" || payload.TenantID == "" || payload.TicketID == "" {
			return nil
		}
		// Attachments are not in the typed event payload; fetch the ticket
		// via the lookup to keep the event surface stable. A nil lookup
		// skips the side effect entirely (useful in tests / phased rollout).
		if maintenanceLookup == nil {
			return nil
		}
		attachments, err := maintenanceLookup.GetAttachments(ctx, payload.TenantID, payload.TicketID)
		if err != nil {
			return fmt.Errorf("fetch maintenance attachments for ticket %s: %w", payload.TicketID, err)
		}
		if len(attachments) == 0 {
			return nil
		}

		now := time.Now()
		for idx, url := range attachments {
			if strings.TrimSpace(url) == "" {
				continue
			}
			id := events.DeriveNotificationID(payload.TicketID, "document", "attachment", fmt.Sprintf("%d", idx))
			// Idempotency check.
			existing, _ := docService.ListByEntity(ctx, payload.TicketID, "maintenance", payload.TenantID)
			alreadyExists := false
			for _, d := range existing {
				if d != nil && d.ID == id {
					alreadyExists = true
					break
				}
			}
			if alreadyExists {
				continue
			}
			doc := &document.Document{
				ID:                id,
				TenantID:          payload.TenantID,
				Name:              fmt.Sprintf("Comprovante Manutenção (#%s) %d", payload.TicketID, idx+1),
				FileURL:           url,
				FileType:          inferFileType(url),
				Category:          document.CategoryComprovante,
				Status:            document.StatusAssinado,
				EntityID:          payload.TicketID,
				EntityType:        "maintenance",
				ContractID:        payload.ContractID,
				Source:            document.SourceOps,
				UploadedBy:        "system:toca-ops",
				UploadDate:        now,
				PersistenceStatus: document.PersistencePending,
				Signers:           []document.DocumentSigner{},
				Tags:              []string{"manutencao", strings.ToLower(payload.Category)},
				Version:           1,
				CreatedAt:         now,
				UpdatedAt:         now,
			}
			if err := docService.Create(ctx, doc); err != nil {
				return fmt.Errorf("create comprovante document for ticket %s: %w", payload.TicketID, err)
			}
		}
		return nil
	}
}

// MaintenanceTicketLookup is the narrow surface a document-side subscriber
// needs from toca-ops to fetch the attachments list. Implemented by an
// HTTP client wrapper in cmd/server/main.go; defined as an interface so
// tests can stub it without spinning up the ops service.
type MaintenanceTicketLookup interface {
	GetAttachments(ctx context.Context, tenantID, ticketID string) ([]string, error)
}

func inspectionTypeLabel(t string) string {
	switch strings.ToUpper(strings.TrimSpace(t)) {
	case "ENTRY":
		return "Entrada"
	case "EXIT":
		return "Saída"
	case "PERIODIC":
		return "Periódica"
	default:
		return t
	}
}

func inferFileType(url string) string {
	lower := strings.ToLower(url)
	switch {
	case strings.HasSuffix(lower, ".pdf"):
		return "application/pdf"
	case strings.HasSuffix(lower, ".png"):
		return "image/png"
	case strings.HasSuffix(lower, ".jpg"), strings.HasSuffix(lower, ".jpeg"):
		return "image/jpeg"
	case strings.HasSuffix(lower, ".heic"):
		return "image/heic"
	default:
		return "application/octet-stream"
	}
}

// decodeMaintenanceCompletedPayloadForDocs mirrors the financial-side
// decoder but lives in this package to avoid a cross-package import for
// the helper. Same logic, same fallbacks.
func decodeMaintenanceCompletedPayloadForDocs(event events.Event) (contracts.MaintenanceCompletedEventPayload, error) {
	switch raw := event.Payload().(type) {
	case contracts.MaintenanceCompletedEventPayload:
		return raw, nil
	case contracts.MaintenanceCompletedEvent:
		return raw.Data, nil
	case map[string]interface{}:
		out := contracts.MaintenanceCompletedEventPayload{
			TicketID:        dealGetStr(raw, "ticket_id"),
			TenantID:        dealGetStr(raw, "tenant_id"),
			ContractID:      dealGetStr(raw, "contract_id"),
			RentalID:        dealGetStr(raw, "rental_id"),
			PropertyID:      dealGetStr(raw, "property_id"),
			RequesterLeadID: dealGetStr(raw, "requester_lead_id"),
			Category:        dealGetStr(raw, "category"),
			PayerRole:       dealGetStr(raw, "payer_role"),
			CompletedAt:     dealGetStr(raw, "completed_at"),
			Timestamp:       dealGetStr(raw, "timestamp"),
		}
		if v, ok := raw["actual_cost"].(float64); ok {
			out.ActualCost = v
		}
		if v, ok := raw["estimated_cost"].(float64); ok {
			out.EstimatedCost = v
		}
		return out, nil
	default:
		return contracts.MaintenanceCompletedEventPayload{}, fmt.Errorf("unsupported payload type %T", raw)
	}
}
