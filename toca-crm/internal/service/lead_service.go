package service

import (
	"context"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/toca-crm/internal/repository/mongodb"
)

// LeadCreatedEvent is published when a new lead is created
type LeadCreatedEvent struct {
	LeadID           string    `json:"lead_id"`
	TenantID         string    `json:"tenant_id"`
	LeadName         string    `json:"name"`
	Email            string    `json:"email"`
	Phone            string    `json:"phone"`
	Source           string    `json:"source"`
	AssignedBrokerID string    `json:"assigned_broker_id"`
	Timestamp        time.Time `json:"timestamp"`
}

func (e LeadCreatedEvent) Name() string      { return "lead.created" }
func (e LeadCreatedEvent) Payload() interface{} { return e }

// LeadStatusChangedEvent is published when a lead's status changes
type LeadStatusChangedEvent struct {
	LeadID    string    `json:"lead_id"`
	TenantID  string    `json:"tenant_id"`
	OldStatus string    `json:"old_status"`
	NewStatus string    `json:"new_status"`
	Timestamp time.Time `json:"timestamp"`
}

func (e LeadStatusChangedEvent) Name() string      { return "lead.status_changed" }
func (e LeadStatusChangedEvent) Payload() interface{} { return e }

type LeadService struct {
	repo         *mongodb.LeadRepository
	rouletteRepo *mongodb.RouletteRepository
	eventBus     events.EventBus
}

func NewLeadService(repo *mongodb.LeadRepository, rouletteRepo *mongodb.RouletteRepository, eventBus events.EventBus) *LeadService {
	return &LeadService{
		repo:         repo,
		rouletteRepo: rouletteRepo,
		eventBus:     eventBus,
	}
}

func (s *LeadService) Create(ctx context.Context, l *lead.Lead) error {
	// Auto-assign broker if not provided and tenant ID is available
	if l.AssignedBrokerID == "" && l.TenantID != "" {
		brokerID, err := s.rouletteRepo.NextBroker(ctx, l.TenantID)
		if err == nil && brokerID != "" {
			l.AssignedBrokerID = brokerID
		}
	}

	if err := s.repo.Create(ctx, l); err != nil {
		return err
	}

	// Publish lead.created event
	if s.eventBus != nil {
		evt := LeadCreatedEvent{
			LeadID:           l.ID,
			TenantID:         l.TenantID,
			LeadName:         l.Name,
			Email:            l.Email,
			Phone:            l.Phone,
			Source:           string(l.Source),
			AssignedBrokerID: l.AssignedBrokerID,
			Timestamp:        time.Now(),
		}
		_ = s.eventBus.Publish(ctx, evt)
	}

	return nil
}

func (s *LeadService) GetByID(ctx context.Context, id string) (*lead.Lead, error) {
	return s.repo.GetByID(ctx, id)
}

func (s *LeadService) Update(ctx context.Context, l *lead.Lead) error {
	// Get existing lead to detect status changes
	existing, err := s.repo.GetByID(ctx, l.ID)
	if err != nil {
		return s.repo.Update(ctx, l)
	}

	if err := s.repo.Update(ctx, l); err != nil {
		return err
	}

	// Publish lead.status_changed event if status changed
	if s.eventBus != nil && existing.Status != l.Status {
		evt := LeadStatusChangedEvent{
			LeadID:    l.ID,
			TenantID:  l.TenantID,
			OldStatus: string(existing.Status),
			NewStatus: string(l.Status),
			Timestamp: time.Now(),
		}
		_ = s.eventBus.Publish(ctx, evt)
	}

	return nil
}

func (s *LeadService) Delete(ctx context.Context, id string) error {
	return s.repo.Delete(ctx, id)
}

func (s *LeadService) List(ctx context.Context, tenantID string, limit, offset int64, status string, search string, role string, isClient *bool) ([]*lead.Lead, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset, status, search, role, isClient)
}

func (s *LeadService) GetStats(ctx context.Context, tenantID string) (int64, map[string]int64, float64, error) {
	return s.repo.GetStats(ctx, tenantID)
}

// Roulette methods

func (s *LeadService) GetRouletteConfig(ctx context.Context, tenantID string) (*lead.RouletteConfig, error) {
	return s.rouletteRepo.GetConfig(ctx, tenantID)
}

func (s *LeadService) UpdateRouletteConfig(ctx context.Context, tenantID string, dto lead.UpdateRouletteConfigDTO) (*lead.RouletteConfig, error) {
	config, err := s.rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	if dto.Enabled != nil {
		config.Enabled = *dto.Enabled
	}
	if dto.ActiveBrokers != nil {
		config.ActiveBrokers = dto.ActiveBrokers
	}

	// Rules & SLA updates
	if dto.DistMethod != nil {
		config.DistMethod = *dto.DistMethod
	}
	if dto.RespectSpecialty != nil {
		config.RespectSpecialty = *dto.RespectSpecialty
	}
	if dto.RespectRegion != nil {
		config.RespectRegion = *dto.RespectRegion
	}
	if dto.RespectSchedule != nil {
		config.RespectSchedule = *dto.RespectSchedule
	}
	if dto.AutoCapLimit != nil {
		config.AutoCapLimit = *dto.AutoCapLimit
	}
	if dto.SLATiers != nil {
		config.SLATiers = dto.SLATiers
	}
	if dto.Escalation != nil {
		config.Escalation = dto.Escalation
	}
	if dto.NotifChannels != nil {
		config.NotifChannels = dto.NotifChannels
	}

	// Qualification Forms
	if dto.QualFields != nil {
		config.QualFields = dto.QualFields
	}

	if err := s.rouletteRepo.UpdateConfig(ctx, config); err != nil {
		return nil, err
	}

	return config, nil
}
