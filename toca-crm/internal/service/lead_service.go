package service

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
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
	Status           string    `json:"status"`
	Timestamp        time.Time `json:"timestamp"`
}

func (e LeadCreatedEvent) EventID() string      { return fmt.Sprintf("%s-%s-%d", e.Name(), e.LeadID, time.Now().UnixNano()) }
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

func (e LeadStatusChangedEvent) EventID() string      { return fmt.Sprintf("%s-%s-%d", e.Name(), e.LeadID, time.Now().UnixNano()) }
func (e LeadStatusChangedEvent) Name() string      { return "lead.status_changed" }
func (e LeadStatusChangedEvent) Payload() interface{} { return e }

type LeadService struct {
	repo         lead.Repository
	rouletteRepo lead.RouletteRepository
	historyRepo  lead.RouletteHistoryRepository
	brokerRepo   broker.Repository
	eventBus     events.EventBus

	bootstrapMu   sync.Mutex
	bootstrapping map[string]bool // tenantID -> running
}

func NewLeadService(
	repo lead.Repository,
	rouletteRepo lead.RouletteRepository,
	historyRepo lead.RouletteHistoryRepository,
	brokerRepo broker.Repository,
	eventBus events.EventBus,
) *LeadService {
	return &LeadService{
		repo:         repo,
		rouletteRepo: rouletteRepo,
		historyRepo:  historyRepo,
		brokerRepo:   brokerRepo,
		eventBus:     eventBus,
		bootstrapping: map[string]bool{},
	}
}

func (s *LeadService) Create(ctx context.Context, l *lead.Lead) error {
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
			Status:           string(l.Status),
			Timestamp:        time.Now(),
		}
		_ = s.eventBus.Publish(ctx, evt)

		// Se o lead já nascer com um corretor atribuído (ex: cadastro manual pelo Admin), dispara notificação
		if l.AssignedBrokerID != "" {
			channels := []string{}
			if cfg, _ := s.rouletteRepo.GetConfig(ctx, l.TenantID); cfg != nil {
				for _, ch := range cfg.NotifChannels {
					if ch.Enabled {
						channels = append(channels, ch.Name)
					}
				}
			}
			
			_ = s.eventBus.Publish(ctx, LeadAssignedEvent{
				LeadID:   l.ID,
				TenantID: l.TenantID,
				BrokerID: l.AssignedBrokerID,
				Channels: channels,
			})
		}
	}

	// Garantia de tempo real: tenta atribuir imediatamente no create quando vier sem corretor.
	// Isso evita depender 100% do consumo assíncrono (RabbitMQ) para o caso de lead criado pela UI/API.
	// Removido sync assignByRoulette daqui para não causar dependência circular.
	// A atribuição agora será tratada pelo worker ou webhook que consome lead.created.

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

	// Publish lead.assigned event if broker changed
	if s.eventBus != nil && existing.AssignedBrokerID != l.AssignedBrokerID && l.AssignedBrokerID != "" {
		// Try to load roulette config to see which channels to notify
		channels := []string{}
		if cfg, _ := s.rouletteRepo.GetConfig(ctx, l.TenantID); cfg != nil {
			for _, ch := range cfg.NotifChannels {
				if ch.Enabled {
					channels = append(channels, ch.Name)
				}
			}
		}
		
		_ = s.eventBus.Publish(ctx, LeadAssignedEvent{
			LeadID:   l.ID,
			TenantID: l.TenantID,
			BrokerID: l.AssignedBrokerID,
			Channels: channels,
		})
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

func (s *LeadService) List(ctx context.Context, tenantID string, limit, offset int64, status string, search string, role string, isClient *bool, brokerID string) ([]*lead.Lead, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset, status, search, role, isClient, brokerID)
}

func (s *LeadService) GetStats(ctx context.Context, tenantID string, brokerID string) (int64, map[string]int64, float64, error) {
	return s.repo.GetStats(ctx, tenantID, brokerID)
}

// ClientInvitedEvent is published when a client is invited to the portal
type ClientInvitedEvent struct {
	Email      string `json:"email"`
	ClientName string `json:"name"`
	Phone      string `json:"phone"`
}

func (e ClientInvitedEvent) EventID() string {
	return fmt.Sprintf("%s-%s-%d", e.Name(), e.Email, time.Now().UnixNano())
}
func (e ClientInvitedEvent) Name() string      { return "auth.client.invited" }
func (e ClientInvitedEvent) Payload() interface{} { return e }

func (s *LeadService) InviteClient(ctx context.Context, id string) error {
	l, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if l == nil {
		return fmt.Errorf("lead not found")
	}

	if l.Email == "" {
		return fmt.Errorf("lead must have an email to be invited")
	}

	if s.eventBus != nil {
		evt := ClientInvitedEvent{
			Email:      l.Email,
			ClientName: l.Name,
			Phone:      l.Phone,
		}
		_ = s.eventBus.Publish(ctx, evt)
	}

	return nil
}

