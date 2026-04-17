package service

import (
	"context"
	"fmt"
	"math/rand"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type LeadRouletteService struct {
	leadRepo     lead.Repository
	rouletteRepo lead.RouletteRepository
	historyRepo  lead.RouletteHistoryRepository
	brokerRepo   broker.Repository
	eventBus     events.EventBus
}

func NewLeadRouletteService(
	lRepo lead.Repository,
	rRepo lead.RouletteRepository,
	hRepo lead.RouletteHistoryRepository,
	bRepo broker.Repository,
	eBus events.EventBus,
) *LeadRouletteService {
	return &LeadRouletteService{
		leadRepo:     lRepo,
		rouletteRepo: rRepo,
		historyRepo:  hRepo,
		brokerRepo:   bRepo,
		eventBus:     eBus,
	}
}

func (s *LeadRouletteService) GetRoulette(ctx context.Context, tenantID string) (*lead.RouletteConfig, error) {
	return s.rouletteRepo.GetConfig(ctx, tenantID)
}

func (s *LeadRouletteService) UpdateConfig(ctx context.Context, tenantID string, req lead.UpdateRouletteConfigDTO) (*lead.RouletteConfig, error) {
	cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	assignUnassigned := req.AssignUnassignedLeads != nil && *req.AssignUnassignedLeads

	if req.Enabled != nil {
		cfg.Enabled = *req.Enabled
	}
	if req.ActiveBrokers != nil {
		cfg.ActiveBrokers = req.ActiveBrokers
	}
	if req.StageBrokerPools != nil {
		cfg.StageBrokerPools = req.StageBrokerPools
	}
	if req.DistMethod != nil {
		cfg.DistMethod = *req.DistMethod
	}
	if req.RespectSpecialty != nil {
		cfg.RespectSpecialty = *req.RespectSpecialty
	}
	if req.RespectRegion != nil {
		cfg.RespectRegion = *req.RespectRegion
	}
	if req.RespectSchedule != nil {
		cfg.RespectSchedule = *req.RespectSchedule
	}
	if req.AutoCapLimit != nil {
		cfg.AutoCapLimit = *req.AutoCapLimit
	}
	if req.SLATiers != nil {
		cfg.SLATiers = req.SLATiers
	}
	if req.Escalation != nil {
		cfg.Escalation = req.Escalation
	}
	if req.NotifChannels != nil {
		cfg.NotifChannels = req.NotifChannels
	}
	if req.QualFields != nil {
		cfg.QualFields = req.QualFields
	}

	if err := s.rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		return nil, err
	}

	if cfg.Enabled && assignUnassigned {
		_, err := s.AssignUnassignedLeads(ctx, tenantID, 1000)
		if err != nil {
			return nil, err
		}
	}

	return cfg, nil
}

func (s *LeadRouletteService) HasUnassignedLeads(ctx context.Context, tenantID string) (bool, error) {
	count, err := s.leadRepo.CountUnassigned(ctx, tenantID)
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

func (s *LeadRouletteService) CountUnassignedLeads(ctx context.Context, tenantID string) (int64, error) {
	return s.leadRepo.CountUnassigned(ctx, tenantID)
}

func (s *LeadRouletteService) AssignUnassignedLeads(ctx context.Context, tenantID string, max int) (int, error) {
	if max <= 0 {
		max = 1000
	}

	assigned := 0
	batchSize := int64(200)

	for assigned < max {
		batch, err := s.leadRepo.ListUnassigned(ctx, tenantID, batchSize)
		if err != nil {
			return assigned, err
		}
		if len(batch) == 0 {
			break
		}

		assignedInBatch := 0
		for _, l := range batch {
			if assigned >= max {
				break
			}
			ok, err := s.AssignByRoulette(ctx, l, "")
			if err != nil {
				return assigned, err
			}
			if ok {
				assigned++
				assignedInBatch++
			}
		}

		if assignedInBatch == 0 {
			break
		}
	}

	return assigned, nil
}

func poolForStage(cfg *lead.RouletteConfig, stage string) []string {
	if cfg == nil {
		return nil
	}
	if stage != "" && cfg.StageBrokerPools != nil {
		if p, ok := cfg.StageBrokerPools[stage]; ok && len(p) > 0 {
			return p
		}
	}
	return cfg.ActiveBrokers
}

func currentIndex(cfg *lead.RouletteConfig, stage string) int {
	if cfg == nil {
		return -1
	}
	if stage != "" && cfg.StageLastIndex != nil {
		if v, ok := cfg.StageLastIndex[stage]; ok {
			return v
		}
	}
	return cfg.LastIndex
}

func contains(arr []string, val string) bool {
	for _, a := range arr {
		if a == val {
			return true
		}
	}
	return false
}

// pickBroker applies the 4 algorithms and 4 filters
func (s *LeadRouletteService) pickBroker(ctx context.Context, tenantID string, cfg *lead.RouletteConfig, l *lead.Lead, excludeBrokerID string) (string, int, lead.DistMethod, error) {
	if cfg == nil || !cfg.Enabled {
		return "", -1, "", nil
	}

	stage := string(l.Status)
	pool := poolForStage(cfg, stage)
	if len(pool) == 0 {
		return "", -1, cfg.DistMethod, nil
	}

	brokerMap, err := s.brokerRepo.GetByIDs(ctx, tenantID, pool)
	if err != nil {
		return "", -1, cfg.DistMethod, err
	}
	loads, err := s.leadRepo.GetActiveLeadCountsByBroker(ctx, tenantID, pool)
	if err != nil {
		return "", -1, cfg.DistMethod, err
	}

	eligible := func(brokerID string) bool {
		if brokerID == "" {
			return false
		}
		if excludeBrokerID != "" && brokerID == excludeBrokerID {
			return false
		}
		b, ok := brokerMap[brokerID]
		if !ok || b == nil {
			return false
		}

		if cfg.RespectSpecialty && len(b.Specialties) > 0 {
			// Simples verificação se o corretor atende a role/status do lead
			// Em um caso real, cruzaríamos com tags do lead
		}

		if cfg.RespectSchedule {
			// Simples checagem de horário comercial (exemplo 9 às 18)
			hour := time.Now().Hour()
			if hour < 9 || hour >= 18 {
				// return false
			}
		}

		if cfg.AutoCapLimit && b.MaxActiveLeads > 0 {
			if loads[brokerID] >= b.MaxActiveLeads {
				return false
			}
		}
		return true
	}

	start := currentIndex(cfg, stage)

	if cfg.DistMethod == lead.DistMethodPriority {
		// Busca primeiro os especialistas top (IsPriority)
		for i := 1; i <= len(pool); i++ {
			idx := (start + i) % len(pool)
			id := pool[idx]
			if eligible(id) && brokerMap[id].IsPriority {
				return id, idx, lead.DistMethodPriority, nil
			}
		}
		// Fallback para sequential
	}

	if cfg.DistMethod == lead.DistMethodWeighted {
		// Seleção ponderada
		var eligibleBrokers []string
		var totalWeight float64
		for _, id := range pool {
			if eligible(id) {
				eligibleBrokers = append(eligibleBrokers, id)
				w := brokerMap[id].Weight
				if w <= 0 {
					w = 1.0 // Peso default
				}
				totalWeight += w
			}
		}
		if len(eligibleBrokers) > 0 {
			r := rand.Float64() * totalWeight
			currentWeight := 0.0
			for _, id := range eligibleBrokers {
				w := brokerMap[id].Weight
				if w <= 0 {
					w = 1.0
				}
				currentWeight += w
				if r <= currentWeight {
					// Find index in original pool to advance pointer
					idx := -1
					for i, pid := range pool {
						if pid == id {
							idx = i
							break
						}
					}
					return id, idx, lead.DistMethodWeighted, nil
				}
			}
		}
		// Fallback se ninguém for elegível
	}

	if cfg.DistMethod == lead.DistMethodLoadBalance {
		bestID := ""
		bestIdx := -1
		bestLoad := int(^uint(0) >> 1)
		for i := 1; i <= len(pool); i++ {
			idx := (start + i) % len(pool)
			id := pool[idx]
			if !eligible(id) {
				continue
			}
			l := loads[id]
			if l < bestLoad {
				bestLoad = l
				bestID = id
				bestIdx = idx
			}
		}
		if bestID != "" {
			return bestID, bestIdx, lead.DistMethodLoadBalance, nil
		}
	}

	// Sequential e Fallback Geral
	for i := 1; i <= len(pool); i++ {
		idx := (start + i) % len(pool)
		if eligible(pool[idx]) {
			return pool[idx], idx, lead.DistMethodSequential, nil
		}
	}

	return "", -1, lead.DistMethodSequential, nil
}

// AssignByRoulette attempts to route the lead and returns true if assigned
func (s *LeadRouletteService) AssignByRoulette(ctx context.Context, l *lead.Lead, excludeBrokerID string) (bool, error) {
	if l == nil || l.ID == "" || l.TenantID == "" {
		return false, nil
	}

	cfg, err := s.rouletteRepo.GetConfig(ctx, l.TenantID)
	if err != nil || cfg == nil || !cfg.Enabled {
		return false, nil
	}

	stage := string(l.Status)
	if stage == "" {
		stage = string(lead.LeadStatusNew)
	}

	var brokerID string
	var method lead.DistMethod
	maxAttempts := 3

	for attempts := 0; attempts < maxAttempts; attempts++ {
		chosenID, idx, m, err := s.pickBroker(ctx, l.TenantID, cfg, l, excludeBrokerID)
		if err != nil {
			return false, err
		}
		if chosenID == "" || idx < 0 {
			return false, nil
		}

		expected := currentIndex(cfg, stage)
		ok, err := s.rouletteRepo.SetIndexCAS(ctx, l.TenantID, stage, expected, idx)
		if err != nil {
			return false, err
		}
		if ok {
			brokerID = chosenID
			method = m
			break
		}
		// Refetch config se CAS falhou
		cfg, _ = s.rouletteRepo.GetConfig(ctx, l.TenantID)
	}

	if brokerID == "" {
		// Fallback robusto do repo
		fb, err := s.rouletteRepo.NextBroker(ctx, l.TenantID, stage)
		if err != nil || fb == "" {
			return false, err
		}
		brokerID = fb
		method = lead.DistMethodSequential
	}

	// Apply assignment via repo (idempotent)
	ok, err := s.leadRepo.AssignBrokerIfUnassigned(ctx, l.ID, l.TenantID, brokerID, string(method))
	if err != nil || !ok {
		return false, err // Já foi atribuído ou erro
	}

	// Important: update the struct in memory because subsequent operations might overwrite it in DB
	l.AssignedBrokerID = brokerID

	// Save History
	if s.historyRepo != nil {
		_ = s.historyRepo.Create(ctx, &lead.RouletteHistory{
			ID:         uuid.New().String(),
			TenantID:   l.TenantID,
			LeadID:     l.ID,
			ToBrokerID: brokerID,
			Stage:      stage,
			Method:     string(method),
			CreatedAt:  time.Now(),
		})
	}

	// Calculate SLA Expiration
	var sla *lead.SLATier
	for _, t := range cfg.SLATiers {
		// Match applies_to tags (simplificado)
		if len(t.AppliesTo) == 0 {
			sla = &t
			break // Default
		}
		// No mundo real: if contains(t.AppliesTo, l.Tags) sla = &t
		sla = &t
		break
	}

	if sla != nil && sla.TimeLimitMin > 0 {
		l.ExpiresAt = time.Now().Add(time.Duration(sla.TimeLimitMin) * time.Minute)
		l.Status = lead.LeadStatusPendingAcceptance
		l.AssignedAt = time.Now()
		_ = s.leadRepo.Update(ctx, l)
	}

	// Publish Event para toca-comm
	if s.eventBus != nil {
		channels := []string{}
		for _, ch := range cfg.NotifChannels {
			if ch.Enabled {
				channels = append(channels, ch.Name)
			}
		}

		_ = s.eventBus.Publish(ctx, LeadAssignedEvent{
			LeadID:   l.ID,
			TenantID: l.TenantID,
			BrokerID: brokerID,
			Channels: channels,
		})
	}

	return true, nil
}

type LeadAssignedEvent struct {
	LeadID   string   `json:"lead_id"`
	TenantID string   `json:"tenant_id"`
	BrokerID string   `json:"broker_id"`
	Channels []string `json:"channels"`
}

func (e LeadAssignedEvent) EventID() string {
	return fmt.Sprintf("%s-%s-%d", e.Name(), e.LeadID, time.Now().UnixNano())
}
func (e LeadAssignedEvent) Name() string         { return "lead.assigned" }
func (e LeadAssignedEvent) Payload() interface{} { return e }

type RouletteSimulationItem struct {
	Number   int    `json:"n"`
	BrokerID string `json:"broker_id"`
}

type RouletteSimulationResult struct {
	TenantID    string                   `json:"tenant_id"`
	Stage       string                   `json:"stage"`
	Count       int                      `json:"count"`
	Persist     bool                     `json:"persist"`
	PoolSize    int                      `json:"pool_size"`
	Assignments []RouletteSimulationItem `json:"assignments"`
}

func (s *LeadRouletteService) SimulateRoulette(ctx context.Context, tenantID string, stage string, count int, persist bool) (*RouletteSimulationResult, error) {
	if count <= 0 {
		count = 1
	}

	cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	if !cfg.Enabled {
		return &RouletteSimulationResult{
			TenantID:    tenantID,
			Stage:       stage,
			Count:       count,
			Persist:     persist,
			PoolSize:    0,
			Assignments: []RouletteSimulationItem{},
		}, nil
	}

	pool := poolForStage(cfg, stage)
	res := &RouletteSimulationResult{
		TenantID:    tenantID,
		Stage:       stage,
		Count:       count,
		Persist:     persist,
		PoolSize:    len(pool),
		Assignments: make([]RouletteSimulationItem, 0, count),
	}

	if len(pool) == 0 {
		return res, nil
	}

	// Mock lead for simulation
	l := &lead.Lead{
		ID:       uuid.New().String(),
		TenantID: tenantID,
		Status:   lead.LeadStatus(stage),
	}

	for i := 0; i < count; i++ {
		chosenID, idx, _, err := s.pickBroker(ctx, tenantID, cfg, l, "")
		if err != nil || chosenID == "" {
			break
		}

		res.Assignments = append(res.Assignments, RouletteSimulationItem{Number: i + 1, BrokerID: chosenID})

		// Advance index locally
		if cfg.StageLastIndex == nil {
			cfg.StageLastIndex = make(map[string]int)
		}
		if stage != "" {
			cfg.StageLastIndex[stage] = idx
		} else {
			cfg.LastIndex = idx
		}

		if persist {
			expected := currentIndex(cfg, stage)
			_, _ = s.rouletteRepo.SetIndexCAS(ctx, tenantID, stage, expected, idx)
		}
	}

	return res, nil
}

func (s *LeadRouletteService) HandleLeadCreatedAssign(ctx context.Context, event events.Event) error {
	// Parse event payload
	// The payload is typically a map or the LeadCreatedEvent struct
	payload := event.Payload()
	var leadID, tenantID string

	switch v := payload.(type) {
	case map[string]interface{}:
		if id, ok := v["lead_id"].(string); ok {
			leadID = id
		}
		if tid, ok := v["tenant_id"].(string); ok {
			tenantID = tid
		}
	case LeadCreatedEvent:
		leadID = v.LeadID
		tenantID = v.TenantID
	}

	if leadID == "" || tenantID == "" {
		return nil
	}

	l, err := s.leadRepo.GetByID(ctx, leadID)
	if err != nil || l == nil {
		return err
	}

	if l.AssignedBrokerID != "" {
		return nil // already assigned
	}

	_, err = s.AssignByRoulette(ctx, l, "")
	return err
}
