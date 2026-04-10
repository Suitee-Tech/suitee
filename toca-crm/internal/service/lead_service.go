package service

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/google/uuid"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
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
	}

	// Garantia de tempo real: tenta atribuir imediatamente no create quando vier sem corretor.
	// Isso evita depender 100% do consumo assíncrono (RabbitMQ) para o caso de lead criado pela UI/API.
	// Importante: a rotina também é idempotente e valida no DB se já foi atribuído.
	if l.AssignedBrokerID == "" {
		logger.Info("lead criado sem corretor; tentando atribuir via roleta (sync)", "lead_id", l.ID, "tenant_id", l.TenantID, "stage", string(l.Status))
		_, _ = s.assignByRoulette(ctx, l.ID, l.TenantID, string(l.Status))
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
	wasEnabled := config.Enabled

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

	// Ao (re)ativar a roleta, faça bootstrap: distribuir leads pendentes (sem corretor).
	// Isso resolve o caso em que existiam leads criados durante a pausa ou antes da primeira ativação.
	if !wasEnabled && config.Enabled {
		go s.BootstrapUnassignedLeads(tenantID)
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
	pool := s.poolForStage(cfg, stage)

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

	// Carrega brokers/carga para simulação respeitar elegibilidade/capacidade
	brokerMap, err := s.brokerRepo.GetByIDs(ctx, tenantID, pool)
	if err != nil {
		return nil, err
	}
	loads, err := s.repo.GetActiveLeadCountsByBroker(ctx, tenantID, pool)
	if err != nil {
		return nil, err
	}
	eligible := func(brokerID string) bool {
		b, ok := brokerMap[brokerID]
		if !ok || b == nil || !b.Active {
			return false
		}
		if b.Role != "corretor" && b.Role != "gestor" && b.Role != "gerente" && b.Role != "admin" && b.Role != "owner" {
			return false
		}
		if cfg.AutoCapLimit && b.MaxActiveLeads > 0 && loads[brokerID] >= b.MaxActiveLeads {
			return false
		}
		return true
	}

	if persist {
		for i := 0; i < count; i++ {
			var chosen string
			for attempt := 0; attempt < 5; attempt++ {
				cfg2, err := s.rouletteRepo.GetConfig(ctx, tenantID)
				if err != nil {
					return nil, err
				}
				chosen, idx, _, err := s.pickBroker(ctx, tenantID, cfg2, stage, "")
				if err != nil {
					return nil, err
				}
				if chosen == "" || idx < 0 {
					break
				}
				expected := s.currentIndex(cfg2, stage)
				ok, err := s.rouletteRepo.SetIndexCAS(ctx, tenantID, stage, expected, idx)
				if err != nil {
					return nil, err
				}
				if ok {
					break
				}
			}
			if chosen == "" {
				break
			}
			res.Assignments = append(res.Assignments, RouletteSimulationItem{Number: i + 1, BrokerID: chosen})
		}
		return res, nil
	}

	// Dry-run: calcula localmente sem persistir, movendo ponteiro e simulando incremento de carga
	lastIdx := s.currentIndex(cfg, stage)
	for i := 0; i < count; i++ {
		chosenID := ""
		chosenIdx := -1

		if cfg.DistMethod == "" || cfg.DistMethod == lead.DistMethodSequential {
			for step := 1; step <= len(pool); step++ {
				idx := (lastIdx + step) % len(pool)
				if eligible(pool[idx]) {
					chosenID = pool[idx]
					chosenIdx = idx
					break
				}
			}
		} else if cfg.DistMethod == lead.DistMethodLoadBalance {
			bestLoad := int(^uint(0) >> 1)
			for step := 1; step <= len(pool); step++ {
				idx := (lastIdx + step) % len(pool)
				id := pool[idx]
				if !eligible(id) {
					continue
				}
				if loads[id] < bestLoad {
					bestLoad = loads[id]
					chosenID = id
					chosenIdx = idx
				}
			}
		}

		if chosenID == "" || chosenIdx < 0 {
			break
		}
		res.Assignments = append(res.Assignments, RouletteSimulationItem{Number: i + 1, BrokerID: chosenID})
		// avança ponteiro e simula aumento de carga
		lastIdx = chosenIdx
		loads[chosenID] = loads[chosenID] + 1
	}

	return res, nil
}

func (s *LeadService) poolForStage(cfg *lead.RouletteConfig, stage string) []string {
	if cfg == nil {
		return nil
	}
	if stage != "" && cfg.StageBrokerPools != nil {
		if p, ok := cfg.StageBrokerPools[stage]; ok && len(p) > 0 {
			// Regra de elegibilidade: o pool da etapa não pode “furar” o active_brokers.
			allowed := map[string]struct{}{}
			for _, id := range cfg.ActiveBrokers {
				allowed[id] = struct{}{}
			}
			out := make([]string, 0, len(p))
			for _, id := range p {
				if _, ok := allowed[id]; ok {
					out = append(out, id)
				}
			}
			if len(out) > 0 {
				return out
			}
		}
	}
	return cfg.ActiveBrokers
}

func (s *LeadService) currentIndex(cfg *lead.RouletteConfig, stage string) int {
	if cfg == nil {
		return -1
	}
	if stage != "" && cfg.StageLastIndex != nil {
		if v, ok := cfg.StageLastIndex[stage]; ok {
			return v
		}
		return -1
	}
	return cfg.LastIndex
}

// pickBroker é a implementação real de seleção considerando elegibilidade (broker.active + pool + capacidade).
func (s *LeadService) pickBroker(ctx context.Context, tenantID string, cfg *lead.RouletteConfig, stage string, excludeBrokerID string) (string, int, lead.DistMethod, error) {
	if cfg == nil || !cfg.Enabled {
		return "", -1, "", nil
	}

	pool := s.poolForStage(cfg, stage)
	if len(pool) == 0 {
		return "", -1, cfg.DistMethod, nil
	}

	// Carrega brokers e cargas
	brokerMap, err := s.brokerRepo.GetByIDs(ctx, tenantID, pool)
	if err != nil {
		return "", -1, cfg.DistMethod, err
	}
	loads, err := s.repo.GetActiveLeadCountsByBroker(ctx, tenantID, pool)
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
		// Block distribution if the user's role is no longer a valid broker role
		if b.Role != "corretor" && b.Role != "gestor" && b.Role != "gerente" && b.Role != "admin" && b.Role != "owner" {
			return false
		}
		// Observação: b.Active pode estar ausente em bases legadas/seeds (default false no decode do Go).
		// Como a elegibilidade "online/pausado" já é controlada pelo pool da roleta (active_brokers),
		// não bloqueamos distribuição pelo flag Active aqui.
		if cfg.AutoCapLimit && b.MaxActiveLeads > 0 {
			if loads[brokerID] >= b.MaxActiveLeads {
				return false
			}
		}
		return true
	}

	start := s.currentIndex(cfg, stage)

	// Sequential: pega o próximo elegível na ordem.
	if cfg.DistMethod == "" || cfg.DistMethod == lead.DistMethodSequential {
		for i := 1; i <= len(pool); i++ {
			idx := (start + i) % len(pool)
			if eligible(pool[idx]) {
				return pool[idx], idx, lead.DistMethodSequential, nil
			}
		}
		return "", -1, lead.DistMethodSequential, nil
	}

	// Load-balance: escolhe o menor load, com desempate pela ordem de varredura a partir do ponteiro.
	if cfg.DistMethod == lead.DistMethodLoadBalance {
		bestID := ""
		bestIdx := -1
		bestLoad := int(^uint(0) >> 1) // max int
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
		return bestID, bestIdx, lead.DistMethodLoadBalance, nil
	}

	// Outros métodos ainda não suportados no backend (mantemos fallback previsível).
	for i := 1; i <= len(pool); i++ {
		idx := (start + i) % len(pool)
		if eligible(pool[idx]) {
			return pool[idx], idx, lead.DistMethodSequential, nil
		}
	}
	return "", -1, lead.DistMethodSequential, nil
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
	if status == "" {
		status = string(lead.LeadStatusNew)
	}

	// Se o evento veio sem broker, mas o lead já está atribuído no DB (ex.: atribuição síncrona no create),
	// não avançamos o ponteiro da roleta.
	if existing, err := s.repo.GetByID(ctx, leadID); err == nil && existing != nil && existing.AssignedBrokerID != "" {
		return nil
	}
	// Se o payload já veio atribuído, não mexe.
	if assigned != "" {
		return nil
	}

	_, err := s.assignByRoulette(ctx, leadID, tenantID, status)
	return err
}

// assignByRoulette atribui um corretor de forma idempotente, avançando o ponteiro com CAS e publicando lead.assigned.
// stage é tipicamente o status do lead ("NEW", "QUALIFIED"...).
func (s *LeadService) assignByRoulette(ctx context.Context, leadID, tenantID, stage string) (bool, error) {
	if leadID == "" || tenantID == "" {
		return false, nil
	}
	if stage == "" {
		stage = string(lead.LeadStatusNew)
	}

	// Idempotência: se já foi atribuído, não faz nada (e não avança ponteiro).
	if existing, err := s.repo.GetByID(ctx, leadID); err == nil && existing != nil && existing.AssignedBrokerID != "" {
		return false, nil
	}

	// Seleção com CAS do ponteiro para evitar concorrência quebrar o round-robin.
	var brokerID string
	var method lead.DistMethod
	for attempt := 0; attempt < 5; attempt++ {
		cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
		if err != nil {
			logger.Error("erro ao carregar config da roleta", "tenant_id", tenantID, "error", err.Error())
			return false, err
		}
		if !cfg.Enabled {
			logger.Warn("roleta desabilitada; não atribuindo lead", "lead_id", leadID, "tenant_id", tenantID, "stage", stage)
			return false, nil
		}
		pool := s.poolForStage(cfg, stage)
		if len(pool) == 0 {
			logger.Warn("pool da roleta vazio; não há corretores elegíveis", "lead_id", leadID, "tenant_id", tenantID, "stage", stage)
			return false, nil
		}

		// Diagnóstico (apenas na 1ª tentativa): explica por que nenhum corretor está elegível.
		if attempt == 0 {
			brokerMap, err := s.brokerRepo.GetByIDs(ctx, tenantID, pool)
			if err != nil {
				logger.Error("erro ao carregar brokers do pool", "tenant_id", tenantID, "error", err.Error())
			} else {
				missing := make([]string, 0)
				for _, id := range pool {
					if brokerMap[id] == nil {
						missing = append(missing, id)
					}
				}
				logger.Info("diagnóstico roleta: brokers encontrados", "tenant_id", tenantID, "pool_size", len(pool), "found", len(brokerMap), "missing", len(missing))
			}

			loads, err := s.repo.GetActiveLeadCountsByBroker(ctx, tenantID, pool)
			if err != nil {
				logger.Error("erro ao calcular carga por broker", "tenant_id", tenantID, "error", err.Error())
			} else if cfg.AutoCapLimit {
				// Só loga quando a regra de capacidade está ativa
				atCap := 0
				for _, id := range pool {
					b := brokerMap[id]
					if b != nil && b.MaxActiveLeads > 0 && loads[id] >= b.MaxActiveLeads {
						atCap++
					}
				}
				if atCap == len(pool) {
					logger.Warn("diagnóstico roleta: todos os brokers no pool estão no limite de capacidade", "tenant_id", tenantID, "stage", stage, "pool_size", len(pool))
				}
			}
		}

		brokerID, idx, m, err := s.pickBroker(ctx, tenantID, cfg, stage, "")
		if err != nil {
			logger.Error("erro ao selecionar corretor na roleta", "lead_id", leadID, "tenant_id", tenantID, "stage", stage, "error", err.Error())
			return false, err
		}
		if brokerID == "" || idx < 0 {
			logger.Warn("nenhum corretor elegível encontrado pela roleta", "lead_id", leadID, "tenant_id", tenantID, "stage", stage, "pool_size", len(pool))
			return false, nil
		}

		expected := s.currentIndex(cfg, stage)
		ok, err := s.rouletteRepo.SetIndexCAS(ctx, tenantID, stage, expected, idx)
		if err != nil {
			logger.Error("erro ao avançar ponteiro (CAS) da roleta", "tenant_id", tenantID, "stage", stage, "error", err.Error())
			return false, err
		}
		if ok {
			method = m
			break
		}
	}
	if brokerID == "" {
		// Fallback de robustez: se por algum motivo a seleção "inteligente" não retornou broker,
		// fazemos round-robin puro via RouletteRepository (não depende de carga/capacidade).
		// Isso garante que lead manual nunca fique preso sem atribuição quando houver pool configurado.
		fb, err := s.rouletteRepo.NextBroker(ctx, tenantID, stage)
		if err != nil {
			logger.Error("fallback roleta: erro ao obter próximo corretor", "tenant_id", tenantID, "stage", stage, "error", err.Error())
			return false, nil
		}
		if fb == "" {
			logger.Warn("falha ao escolher corretor após retries; fallback também vazio", "lead_id", leadID, "tenant_id", tenantID, "stage", stage)
			return false, nil
		}
		brokerID = fb
		method = lead.DistMethodSequential
		logger.Warn("fallback roleta aplicado: usando round-robin puro", "lead_id", leadID, "tenant_id", tenantID, "stage", stage, "broker_id", brokerID)
	}

	assignedNow, err := s.repo.AssignBrokerIfUnassigned(ctx, leadID, tenantID, brokerID, "Atribuído automaticamente via roleta (round-robin)")
	if err != nil {
		logger.Error("erro ao atribuir corretor no banco", "lead_id", leadID, "tenant_id", tenantID, "broker_id", brokerID, "error", err.Error())
		return false, err
	}
	if !assignedNow {
		logger.Info("lead já estava atribuído; roleta não aplicou", "lead_id", leadID, "tenant_id", tenantID)
		return false, nil
	}

	logger.Info("lead atribuído via roleta", "lead_id", leadID, "tenant_id", tenantID, "broker_id", brokerID, "stage", stage, "method", string(method))

	// Salva auditoria (fonte única de verdade)
	if s.historyRepo != nil {
		_ = s.historyRepo.Create(ctx, &lead.RouletteHistory{
			ID:         uuid.New().String(),
			TenantID:   tenantID,
			LeadID:     leadID,
			ToBrokerID: brokerID,
			Stage:      stage,
			Method:     string(method),
			Reason:     "lead.created",
			CreatedAt:  time.Now(),
		})
	}

	// Publica lead.assigned para outros microsserviços (ex.: notificações)
	if s.eventBus != nil {
		ctx = pkgctx.WithTenantID(ctx, tenantID)
		_ = s.eventBus.Publish(ctx, LeadAssignedEvent{
			LeadID:    leadID,
			TenantID:  tenantID,
			BrokerID:  brokerID,
			Status:    stage,
			Method:    string(method),
			Timestamp: time.Now(),
		})
	}

	return true, nil
}

// BootstrapUnassignedLeads distribui os leads pendentes (sem corretor) para um tenant.
// É chamado automaticamente quando a roleta passa de desabilitada -> habilitada.
func (s *LeadService) BootstrapUnassignedLeads(tenantID string) {
	if tenantID == "" {
		return
	}

	// Evita concorrência por tenant
	s.bootstrapMu.Lock()
	if s.bootstrapping[tenantID] {
		s.bootstrapMu.Unlock()
		return
	}
	s.bootstrapping[tenantID] = true
	s.bootstrapMu.Unlock()

	defer func() {
		s.bootstrapMu.Lock()
		delete(s.bootstrapping, tenantID)
		s.bootstrapMu.Unlock()
	}()

	logger.Info("bootstrap roleta: iniciando distribuição de leads pendentes", "tenant_id", tenantID)
	ctx := pkgctx.WithTenantID(context.Background(), tenantID)

	const batchSize int64 = 100
	for {
		leads, err := s.repo.ListUnassigned(ctx, tenantID, batchSize)
		if err != nil {
			logger.Error("bootstrap roleta: erro ao listar leads pendentes", "tenant_id", tenantID, "error", err.Error())
			return
		}
		if len(leads) == 0 {
			logger.Info("bootstrap roleta: nenhum lead pendente para distribuir", "tenant_id", tenantID)
			return
		}

		assignedCount := 0
		for _, l := range leads {
			if l == nil || l.ID == "" {
				continue
			}
			ok, err := s.assignByRoulette(ctx, l.ID, tenantID, string(l.Status))
			if err != nil {
				logger.Error("bootstrap roleta: erro ao atribuir lead", "tenant_id", tenantID, "lead_id", l.ID, "error", err.Error())
				continue
			}
			if ok {
				assignedCount++
			}
		}

		// Se nada foi atribuído em um batch inteiro, evita loop infinito.
		if assignedCount == 0 {
			logger.Warn("bootstrap roleta: nenhum lead foi atribuído neste lote; interrompendo para evitar loop", "tenant_id", tenantID, "batch_size", len(leads))
			return
		}
	}
}

// RunSLAWorker executa verificações periódicas de SLA e redireciona leads quando configurado.
// MVP: suporta apenas Actions.RedirectNext (demais ações podem ser implementadas via eventos).
func (s *LeadService) RunSLAWorker() {
	ticker := time.NewTicker(60 * time.Second)
	defer ticker.Stop()

	for range ticker.C {
		ctx := context.Background()

		tenantIDs, err := s.rouletteRepo.ListEnabledTenantIDs(ctx)
		if err != nil {
			continue
		}

		for _, tenantID := range tenantIDs {
			cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
			if err != nil || cfg == nil || !cfg.Enabled {
				continue
			}
			if len(cfg.SLATiers) == 0 {
				continue
			}

			for _, tier := range cfg.SLATiers {
				if tier.TimeLimitMin <= 0 || tier.MaxRetries <= 0 {
					continue
				}
				if !tier.Actions.RedirectNext {
					continue
				}
				if len(tier.AppliesTo) == 0 {
					continue
				}

				cutoff := time.Now().Add(-time.Duration(tier.TimeLimitMin) * time.Minute)
				leads, err := s.repo.ListForSLARedirect(ctx, tenantID, tier.AppliesTo, tier.ID, tier.MaxRetries, cutoff, 50)
				if err != nil || len(leads) == 0 {
					continue
				}

				for _, l := range leads {
					if l == nil || l.ID == "" || l.AssignedBrokerID == "" {
						continue
					}
					stage := string(l.Status)

					// Seleciona novo broker excluindo o atual
					var newBrokerID string
					var method lead.DistMethod
					for attempt := 0; attempt < 5; attempt++ {
						cfg2, err := s.rouletteRepo.GetConfig(ctx, tenantID)
						if err != nil || cfg2 == nil || !cfg2.Enabled {
							break
						}
						newBrokerID, idx, m, err := s.pickBroker(ctx, tenantID, cfg2, stage, l.AssignedBrokerID)
						if err != nil {
							break
						}
						if newBrokerID == "" || idx < 0 {
							break
						}

						expected := s.currentIndex(cfg2, stage)
						ok, err := s.rouletteRepo.SetIndexCAS(ctx, tenantID, stage, expected, idx)
						if err != nil {
							break
						}
						if ok {
							method = m
							break
						}
					}

					if newBrokerID == "" || newBrokerID == l.AssignedBrokerID {
						continue
					}

					// Atualiza lead se ainda estiver com o broker esperado (evita corrida)
					ok, err := s.repo.ReassignBrokerIfCurrent(
						ctx,
						l.ID,
						tenantID,
						l.AssignedBrokerID,
						newBrokerID,
						tier.ID,
						fmt.Sprintf("SLA excedido (%s): redirecionado automaticamente", tier.Name),
					)
					if err != nil || !ok {
						continue
					}

					// Auditoria
					if s.historyRepo != nil {
						_ = s.historyRepo.Create(ctx, &lead.RouletteHistory{
							ID:           uuid.New().String(),
							TenantID:     tenantID,
							LeadID:       l.ID,
							FromBrokerID: l.AssignedBrokerID,
							ToBrokerID:   newBrokerID,
							Stage:        stage,
							Method:       string(method),
							Reason:       "sla:" + tier.ID,
							CreatedAt:    time.Now(),
						})
					}

					// Evento para frontend/comm
					if s.eventBus != nil {
						evCtx := pkgctx.WithTenantID(ctx, tenantID)
						_ = s.eventBus.Publish(evCtx, LeadAssignedEvent{
							LeadID:    l.ID,
							TenantID:  tenantID,
							BrokerID:  newBrokerID,
							Status:    stage,
							Method:    string(method),
							Timestamp: time.Now(),
						})
					}
				}
			}
		}
	}
}

func (e LeadStatusChangedEvent) EventID() string {
	return ""
}

func (e LeadAssignedEvent) EventID() string {
	return ""
}

func (e LeadCreatedEvent) EventID() string {
	return ""
}
