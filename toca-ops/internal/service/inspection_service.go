package service

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-ops/internal/domain/inspection"
)

type InspectionService struct {
	repo     inspection.Repository
	eventBus events.EventBus
}

func NewInspectionService(repo inspection.Repository, eventBus events.EventBus) *InspectionService {
	return &InspectionService{repo: repo, eventBus: eventBus}
}

// Create persists a new inspection (typically Status=Agendada) and emits
// InspectionScheduledEvent so toca-deal can pin the inspection id on the
// Contract and toca-comm can notify the parties.
func (s *InspectionService) Create(ctx context.Context, insp *inspection.Inspection) error {
	if insp.PropertyID == "" {
		return fmt.Errorf("property_id is required")
	}
	if err := inspection.ValidateType(insp.Type); err != nil {
		return err
	}
	insp.Type = inspection.NormalizeType(insp.Type)
	if err := s.repo.Create(ctx, insp); err != nil {
		return err
	}
	s.publishScheduled(ctx, insp)
	return nil
}

// CreateScheduled is the entry point for cross-service subscribers (e.g.
// the deal.contract.signed handler) that need a deterministic id so that
// reentries from the broker collapse to the same inspection. Skips the
// repo write when the inspection already exists.
func (s *InspectionService) CreateScheduled(ctx context.Context, id string, insp *inspection.Inspection) error {
	if id != "" {
		existing, err := s.repo.GetByID(ctx, id)
		if err == nil && existing != nil {
			return nil // idempotent — broker redelivery
		}
		insp.ID = id
	}
	return s.Create(ctx, insp)
}

func (s *InspectionService) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	insp, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if insp == nil {
		return nil, fmt.Errorf("inspection not found")
	}
	return insp, nil
}

// Update persists edits. When the transition takes the inspection to
// Concluída with a ReportURL set, fires InspectionCompletedEvent — the
// laudo URL becomes the source for FASE 3's Document creation and the
// closing signal for the termination gate.
func (s *InspectionService) Update(ctx context.Context, insp *inspection.Inspection) error {
	existing, err := s.repo.GetByID(ctx, insp.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("inspection not found")
	}
	if insp.Type != "" {
		if err := inspection.ValidateType(insp.Type); err != nil {
			return err
		}
		insp.Type = inspection.NormalizeType(insp.Type)
	}
	insp.TenantID = existing.TenantID
	insp.CreatedAt = existing.CreatedAt
	if err := s.repo.Update(ctx, insp); err != nil {
		return err
	}
	if existing.Status != inspection.StatusConcluida && insp.Status == inspection.StatusConcluida && insp.ReportURL != "" {
		if insp.CompletedDate == nil {
			now := time.Now()
			insp.CompletedDate = &now
		}
		s.publishCompleted(ctx, insp)
	}
	return nil
}

func (s *InspectionService) Delete(ctx context.Context, id string) error {
	return s.repo.Delete(ctx, id)
}

func (s *InspectionService) List(ctx context.Context, f inspection.ListFilter) ([]*inspection.Inspection, int64, error) {
	return s.repo.List(ctx, f)
}

// RecordDeductions appends an EXIT-vistoria deduction list and publishes
// InspectionDeductionsRecordedEvent so toca-financial materializes a
// Charge against the security deposit for each line. Validates that the
// inspection is EXIT + Concluída — otherwise the deductions would be
// premature (no laudo to back them up).
//
// Idempotent at the consumer side: each deduction maps to a deterministic
// source_event_id keyed by (inspectionID, "deduction", index), so retries
// collapse via the unique index from FASE 1.
func (s *InspectionService) RecordDeductions(ctx context.Context, id string, deductions []inspection.Deduction) (*inspection.Inspection, error) {
	if len(deductions) == 0 {
		return nil, fmt.Errorf("at least one deduction is required")
	}
	insp, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if insp == nil {
		return nil, fmt.Errorf("inspection not found")
	}
	if insp.Type != inspection.TypeExit {
		return nil, fmt.Errorf("deductions are only valid on EXIT inspections (got %s)", insp.Type)
	}
	if insp.Status != inspection.StatusConcluida {
		return nil, fmt.Errorf("deductions require the inspection to be Concluída first")
	}
	// Append to any existing list — the operator may run this in batches.
	insp.Deductions = append(insp.Deductions, deductions...)
	insp.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, insp); err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		total := 0.0
		lines := make([]contracts.DeductionLine, 0, len(deductions))
		for _, d := range deductions {
			total += d.Amount
			lines = append(lines, contracts.DeductionLine{
				Room:        d.Room,
				Description: d.Description,
				Amount:      d.Amount,
			})
		}
		evt := contracts.InspectionDeductionsRecordedEvent{
			EventIDVal: uuid.New().String(),
			Data: contracts.InspectionDeductionsRecordedEventPayload{
				InspectionID: insp.ID,
				TenantID:     insp.TenantID,
				ContractID:   insp.ContractID,
				Deductions:   lines,
				TotalAmount:  total,
				Timestamp:    time.Now().UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to publish inspection.deductions_recorded for id=%s: %v", insp.ID, err)
		}
	}

	return insp, nil
}

// HasCompletedExit verifica se há vistoria de saída concluída com laudo para
// o contrato — pré-requisito para encerramento sem rescisão simplificada.
// Retorna (true, nil) somente quando existe ao menos uma EXIT em StatusConcluida
// com ReportURL preenchido.
func (s *InspectionService) HasCompletedExit(ctx context.Context, tenantID, contractID string) (bool, error) {
	if tenantID == "" || contractID == "" {
		return false, nil
	}
	list, _, err := s.repo.List(ctx, inspection.ListFilter{
		TenantID:   tenantID,
		ContractID: contractID,
		Type:       inspection.TypeExit,
		Limit:      50,
	})
	if err != nil {
		return false, err
	}
	for _, i := range list {
		if i == nil {
			continue
		}
		if i.Status == inspection.StatusConcluida && i.ReportURL != "" {
			return true, nil
		}
	}
	return false, nil
}

func (s *InspectionService) publishScheduled(ctx context.Context, i *inspection.Inspection) {
	if s.eventBus == nil {
		return
	}
	evt := contracts.InspectionScheduledEvent{
		EventIDVal: uuid.New().String(),
		Data: contracts.InspectionScheduledEventPayload{
			InspectionID:  i.ID,
			TenantID:      i.TenantID,
			PropertyID:    i.PropertyID,
			ContractID:    i.ContractID,
			Type:          i.Type,
			ScheduledDate: i.ScheduledDate.UTC().Format(time.RFC3339),
			InspectorID:   i.InspectorID,
			Timestamp:     time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to publish inspection.scheduled for id=%s: %v", i.ID, err)
	}
}

func (s *InspectionService) publishCompleted(ctx context.Context, i *inspection.Inspection) {
	if s.eventBus == nil {
		return
	}
	hasDamage := false
	for _, f := range i.Findings {
		if f.Condition != "" && f.Condition != inspection.ConditionBom {
			hasDamage = true
			break
		}
	}
	completedAt := ""
	if i.CompletedDate != nil {
		completedAt = i.CompletedDate.UTC().Format(time.RFC3339)
	}
	evt := contracts.InspectionCompletedEvent{
		EventIDVal: uuid.New().String(),
		Data: contracts.InspectionCompletedEventPayload{
			InspectionID:  i.ID,
			TenantID:      i.TenantID,
			PropertyID:    i.PropertyID,
			ContractID:    i.ContractID,
			Type:          i.Type,
			CompletedAt:   completedAt,
			ReportURL:     i.ReportURL,
			FindingsCount: len(i.Findings),
			HasDamage:     hasDamage,
			Timestamp:     time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to publish inspection.completed for id=%s: %v", i.ID, err)
	}
}
