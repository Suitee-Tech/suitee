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
	Status           string    `json:"status"`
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
	if dto.StageBrokerPools != nil {
		config.StageBrokerPools = dto.StageBrokerPools
		// Opcionalmente resetar o estado por etapa ao alterar pools, para manter previsibilidade.
		// Se quiser preservar a rotação, remova este reset.
		config.StageLastIndex = map[string]int{}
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

type RouletteSimulationItem struct {
	Number   int    `json:"n"`
	BrokerID string `json:"broker_id"`
}

type RouletteSimulationResult struct {
	TenantID   string                  `json:"tenant_id"`
	Stage      string                  `json:"stage"`
	Count      int                     `json:"count"`
	Persist    bool                    `json:"persist"`
	PoolSize   int                     `json:"pool_size"`
	Assignments []RouletteSimulationItem `json:"assignments"`
}

// SimulateRoulette permite validar a distribuição com N "leads" sem criar registros.
// Se persist=true, avança o estado (last_index / stage_last_index) como se leads reais tivessem entrado.
func (s *LeadService) SimulateRoulette(ctx context.Context, tenantID string, stage string, count int, persist bool) (*RouletteSimulationResult, error) {
	if count <= 0 {
		count = 1
	}

	cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if !cfg.Enabled {
		return &RouletteSimulationResult{
			TenantID: tenantID,
			Stage:    stage,
			Count:    count,
			Persist:  persist,
			PoolSize: 0,
			Assignments: []RouletteSimulationItem{},
		}, nil
	}

	// Determina o pool pela esteira (por status/stage), com fallback para active_brokers
	pool := cfg.ActiveBrokers
	if stage != "" && cfg.StageBrokerPools != nil {
		if p, ok := cfg.StageBrokerPools[stage]; ok && len(p) > 0 {
			pool = p
		}
	}

	res := &RouletteSimulationResult{
		TenantID: tenantID,
		Stage:    stage,
		Count:    count,
		Persist:  persist,
		PoolSize: len(pool),
		Assignments: make([]RouletteSimulationItem, 0, count),
	}

	if len(pool) == 0 {
		return res, nil
	}

	if persist {
		for i := 0; i < count; i++ {
			brokerID, err := s.rouletteRepo.NextBroker(ctx, tenantID, stage)
			if err != nil {
				return nil, err
			}
			if brokerID == "" {
				break
			}
			res.Assignments = append(res.Assignments, RouletteSimulationItem{Number: i + 1, BrokerID: brokerID})
		}
		return res, nil
	}

	// Dry-run: calcula localmente sem persistir
	lastIdx := cfg.LastIndex
	if stage != "" {
		if cfg.StageLastIndex != nil {
			if v, ok := cfg.StageLastIndex[stage]; ok {
				lastIdx = v
			} else {
				lastIdx = -1
			}
		} else {
			lastIdx = -1
		}
	}

	for i := 0; i < count; i++ {
		nextIndex := (lastIdx + 1 + i) % len(pool)
		res.Assignments = append(res.Assignments, RouletteSimulationItem{Number: i + 1, BrokerID: pool[nextIndex]})
	}

	return res, nil
}

// LeadAssignedEvent é publicado após a atribuição automática via roleta (para notificação/auditoria entre serviços).
type LeadAssignedEvent struct {
	LeadID    string    `json:"lead_id"`
	TenantID  string    `json:"tenant_id"`
	BrokerID  string    `json:"broker_id"`
	Status    string    `json:"status"`
	Method    string    `json:"method"`
	Timestamp time.Time `json:"timestamp"`
}

func (e LeadAssignedEvent) Name() string            { return "lead.assigned" }
func (e LeadAssignedEvent) Payload() interface{}   { return e }

// HandleLeadCreatedAssign consome lead.created e atribui corretor via round-robin
// (se ainda estiver sem assigned_broker_id).
func (s *LeadService) HandleLeadCreatedAssign(ctx context.Context, event events.Event) error {
	var leadID, tenantID, status, assigned string

	switch p := event.Payload().(type) {
	case LeadCreatedEvent:
		leadID = p.LeadID
		tenantID = p.TenantID
		status = p.Status
		assigned = p.AssignedBrokerID
	case map[string]interface{}:
		if v, ok := p["lead_id"].(string); ok {
			leadID = v
		}
		if v, ok := p["tenant_id"].(string); ok {
			tenantID = v
		}
		if v, ok := p["status"].(string); ok {
			status = v
		}
		if v, ok := p["assigned_broker_id"].(string); ok {
			assigned = v
		}
	default:
		// Payload inesperado; ignora
		return nil
	}

	if leadID == "" || tenantID == "" {
		return nil
	}
	// Se já veio atribuído (manual), não mexe.
	if assigned != "" {
		return nil
	}
	if status == "" {
		status = string(lead.LeadStatusNew)
	}

	brokerID, err := s.rouletteRepo.NextBroker(ctx, tenantID, status)
	if err != nil || brokerID == "" {
		return err
	}

	assignedNow, err := s.repo.AssignBrokerIfUnassigned(ctx, leadID, tenantID, brokerID, "Atribuído automaticamente via roleta (round-robin)")
	if err != nil {
		return err
	}
	if !assignedNow {
		return nil
	}

	// Publica lead.assigned para outros microsserviços (ex.: notificações)
	if s.eventBus != nil {
		_ = s.eventBus.Publish(ctx, LeadAssignedEvent{
			LeadID:    leadID,
			TenantID:  tenantID,
			BrokerID:  brokerID,
			Status:    status,
			Method:    "round_robin",
			Timestamp: time.Now(),
		})
	}

	return nil
}
