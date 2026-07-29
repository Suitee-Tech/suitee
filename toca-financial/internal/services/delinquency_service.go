package services

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
)

// DelinquencyConfig holds configuration for the delinquency engine
type DelinquencyConfig struct {
	// LateFeePercent is the flat late fee percentage (Brazilian default: 2%)
	LateFeePercent float64
	// MonthlyInterestPercent is the monthly interest rate (Brazilian default: 1%)
	MonthlyInterestPercent float64
	// AutoCreateCollectionAfterDays creates a collection case after N days overdue
	AutoCreateCollectionAfterDays int
	// ProcessInterval is how often the engine runs
	ProcessInterval time.Duration
}

// DefaultDelinquencyConfig returns Brazilian standard defaults
func DefaultDelinquencyConfig() DelinquencyConfig {
	return DelinquencyConfig{
		LateFeePercent:                2.0,
		MonthlyInterestPercent:        1.0,
		AutoCreateCollectionAfterDays: 5,
		ProcessInterval:               1 * time.Hour,
	}
}

// DelinquencyService is the core delinquency management engine
type DelinquencyService struct {
	chargeRepo     charge.RepositoryInterface
	collectionRepo collection.RepositoryInterface
	eventBus       events.EventBus
	config         DelinquencyConfig
	dealClient     contractRateLookup
	// tenantSettings é optional. Quando wired, rateForCharge insere
	// "tenant defaults" no meio da fallback chain: contrato → tenant →
	// global. Sem ele, mantém o comportamento legado (contrato → global).
	tenantSettings *TenantFinancialSettingsService
	db             *database.PostgresDB // opcional: habilita distributed lock no tick (#445)

	stopCh  chan struct{}
	mu      sync.Mutex
	running bool
}

// contractRateLookup is the narrow surface of the deal client we depend on.
// Defining it as a local interface lets tests stub it without dragging the
// full clients.DealClient into the test scope.
type contractRateLookup interface {
	GetContract(ctx context.Context, tenantID, contractID string) (*clients.ContractDTO, error)
}

// SetDealClient wires an optional deal client that lets the delinquency engine
// pick up per-contract multa/juros rates. Nil-safe: callers that don't want
// the lookup can simply skip this call and the global config keeps applying.
func (s *DelinquencyService) SetDealClient(dc contractRateLookup) {
	s.dealClient = dc
}

// SetTenantSettings wires o tenantFinancialSettingsService — quando o
// contrato não traz overrides, rateForCharge consulta o tenant antes de
// cair no default global. Sem isso, contratos sem override caem direto
// para o config global (comportamento legado mantido).
func (s *DelinquencyService) SetTenantSettings(t *TenantFinancialSettingsService) {
	s.tenantSettings = t
}

// WithDB wires the Postgres pool used by Start() para coordenar
// múltiplas instâncias via pg_try_advisory_lock (#445). Sem isso, em
// um deploy com 2+ pods, cada tick processaria os mesmos charges e
// duplicaria fees + collections. Quando db é nil o lock é skipado
// (modo legacy single-instance — útil para dev/test).
func (s *DelinquencyService) WithDB(db *database.PostgresDB) *DelinquencyService {
	s.db = db
	return s
}

// rateForCharge returns the late-fee and monthly-interest percentages that
// should be used for `c`. Fallback chain (highest precedence first):
//
//  1. Per-contract override (contract.LateFeePct / .MonthlyInterestPct)
//     resolved via the deal client.
//  2. Per-tenant default (tenantFinancialSettings) — opcional.
//  3. Global service config (DelinquencyConfig).
//
// Nil-safe at every layer: ausência de dealClient ou tenantSettings cai
// para o próximo nível sem ruído. Errors de lookup também caem para o
// próximo nível silenciosamente (logging fica no caller para evitar
// poluir o tick por cada charge).
func (s *DelinquencyService) rateForCharge(ctx context.Context, c *charge.Charge) (float64, float64) {
	lateFee := s.config.LateFeePercent
	interest := s.config.MonthlyInterestPercent

	// Tenant-level default first — sobrescreve global, mas perde para
	// per-contract abaixo.
	if s.tenantSettings != nil && c != nil && c.TenantID != "" {
		if ts, err := s.tenantSettings.Get(ctx, c.TenantID); err == nil && ts != nil {
			if ts.DefaultLateFeePct > 0 {
				lateFee = ts.DefaultLateFeePct
			}
			if ts.DefaultMonthlyInterestPct > 0 {
				interest = ts.DefaultMonthlyInterestPct
			}
		}
	}

	// Per-contract — vence se trouxer override.
	if s.dealClient == nil || c == nil || c.ContractID == "" {
		return lateFee, interest
	}
	contract, err := s.dealClient.GetContract(ctx, c.TenantID, c.ContractID)
	if err != nil || contract == nil {
		return lateFee, interest
	}
	if contract.LateFeePct > 0 {
		lateFee = contract.LateFeePct
	}
	if contract.MonthlyInterestPct > 0 {
		interest = contract.MonthlyInterestPct
	}
	return lateFee, interest
}

// DelinquencyDashboard contains all dashboard data for the frontend
type DelinquencyDashboard struct {
	Stats           *charge.DelinquencyStats    `json:"stats"`
	AgingReport     []charge.AgingBucket        `json:"aging_report"`
	CollectionStats *collection.CollectionStats `json:"collection_stats"`
}

// ProcessResult contains the result of a delinquency processing run
type ProcessResult struct {
	ChargesMarkedOverdue int       `json:"charges_marked_overdue"`
	LateFessCalculated   int       `json:"late_fees_calculated"`
	CollectionsCreated   int       `json:"collections_created"`
	CollectionsUpdated   int       `json:"collections_updated"`
	ProcessedAt          time.Time `json:"processed_at"`
}

// ChargeOverdueEvent was promoted to pkg/events/contracts.ChargeOverdueEvent
// as part of FASE 4 (integração total). The alias preserves any existing
// callers that import this package symbol while the canonical definition
// lives in the shared contracts package — same wire format.
type ChargeOverdueEvent = contracts.ChargeOverdueEvent

// CollectionCreatedEvent is published when a collection case is auto-created
type CollectionCreatedEvent struct {
	CollectionID string  `json:"collection_id"`
	ContractID   string  `json:"contract_id"`
	TenantID     string  `json:"tenant_id"`
	DebtorID     string  `json:"debtor_id"`
	TotalDebt    float64 `json:"total_debt"`
	DaysOverdue  int     `json:"days_overdue"`
	ChargeCount  int     `json:"charge_count"`
}

func (e CollectionCreatedEvent) Name() string         { return "collection.created" }
func (e CollectionCreatedEvent) Payload() interface{} { return e }

func NewDelinquencyService(
	chargeRepo charge.RepositoryInterface,
	collectionRepo collection.RepositoryInterface,
	eventBus events.EventBus,
	config DelinquencyConfig,
) *DelinquencyService {
	return &DelinquencyService{
		chargeRepo:     chargeRepo,
		collectionRepo: collectionRepo,
		eventBus:       eventBus,
		config:         config,
		stopCh:         make(chan struct{}),
	}
}

// delinquencyLockKey é a chave do pg_try_advisory_lock que coordena
// múltiplas instâncias do toca-financial executando o tick da
// régua de inadimplência simultaneamente (#445). FNV-1a hash do
// string é estável entre processos e ambientes.
const delinquencyLockKey = "toca-financial.delinquency.tick"

// runWithLock executa fn protegido por advisory lock quando s.db está
// wired. Sem db → run direto (modo legacy). Quando outro pod já tem
// o lock, retorna no-op sem erro (não há nada a fazer).
//
// O lock é session-scoped (preso na conn enquanto Releaser não fechar),
// então mesmo que fn demore minutos o outro pod continua bloqueado.
// Ao terminar, libera para o próximo tick (que pode ser deste pod ou
// outro — quem chegar primeiro processa).
func (s *DelinquencyService) runWithLock(ctx context.Context, label string, fn func(context.Context) (*ProcessResult, error)) (*ProcessResult, error, bool) {
	if s.db == nil || !s.db.CanHoldSessionLockDuringWork() {
		// Single-instance / one-connection mode: a session advisory lock would
		// reserve the only pool slot and ProcessOverdueCharges would wait on
		// itself forever. Run without the distributed lock; deployments with
		// multiple replicas must configure DATABASE_MAX_POOL_SIZE >= 2.
		if s.db != nil {
			log.Printf("[Delinquency Engine] %s: advisory lock bypassed — database pool has fewer than 2 connections", label)
		}
		res, err := fn(ctx)
		return res, err, true
	}

	lockRes, releaser, err := s.db.TryAdvisoryLock(ctx, delinquencyLockKey)
	if err != nil {
		// Lock indisponível por erro de infra — log e degrada para
		// "pula este tick" (a próxima iteração tenta de novo). Melhor
		// under-process do que processar concorrentemente sem garantia.
		log.Printf("[Delinquency Engine] %s: advisory lock error: %v", label, err)
		return nil, err, false
	}
	defer func() {
		if relErr := releaser.Release(ctx); relErr != nil {
			log.Printf("[Delinquency Engine] %s: advisory unlock error: %v", label, relErr)
		}
	}()

	if !lockRes.Acquired {
		log.Printf("[Delinquency Engine] %s: skipped — another instance holds the lock (key=%s)",
			label, lockRes.Key)
		return nil, nil, false
	}

	res, err := fn(ctx)
	return res, err, true
}

// Start begins the background delinquency processing loop
func (s *DelinquencyService) Start() {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return
	}
	s.running = true
	s.mu.Unlock()

	go func() {
		log.Println("[Delinquency Engine] Started")
		// Run immediately on start
		result, err, ran := s.runWithLock(context.Background(), "initial", s.ProcessOverdueCharges)
		switch {
		case err != nil:
			log.Printf("[Delinquency Engine] Initial processing error: %v", err)
		case !ran:
			// Outra instância pegou o lock primeiro — esperado em multi-pod.
		default:
			log.Printf("[Delinquency Engine] Initial run: %d overdue, %d fees, %d collections created",
				result.ChargesMarkedOverdue, result.LateFessCalculated, result.CollectionsCreated)
		}

		ticker := time.NewTicker(s.config.ProcessInterval)
		defer ticker.Stop()

		for {
			select {
			case <-ticker.C:
				result, err, ran := s.runWithLock(context.Background(), "tick", s.ProcessOverdueCharges)
				switch {
				case err != nil:
					log.Printf("[Delinquency Engine] Processing error: %v", err)
				case !ran:
					// Skipped (lock contention). Próximo tick tenta de novo.
				default:
					log.Printf("[Delinquency Engine] Processed: %d overdue, %d fees, %d collections",
						result.ChargesMarkedOverdue, result.LateFessCalculated, result.CollectionsCreated)
				}
			case <-s.stopCh:
				log.Println("[Delinquency Engine] Stopped")
				return
			}
		}
	}()
}

// Stop stops the background processing loop
func (s *DelinquencyService) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running {
		close(s.stopCh)
		s.running = false
	}
}

// ProcessOverdueCharges is the main processing function that:
// 1. Finds all pending charges past due
// 2. Marks them as OVERDUE
// 3. Calculates late fees and interest
// 4. Creates or updates collection cases
func (s *DelinquencyService) ProcessOverdueCharges(ctx context.Context) (*ProcessResult, error) {
	result := &ProcessResult{ProcessedAt: time.Now()}

	// 1. Get all tenants with pending past-due charges
	tenantIDs, err := s.chargeRepo.ListDistinctTenantIDs(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to list distinct tenant IDs: %w", err)
	}

	if len(tenantIDs) == 0 {
		return result, nil
	}

	// Collect charges from all tenants
	var pendingCharges []*charge.Charge
	for _, tid := range tenantIDs {
		charges, err := s.chargeRepo.ListPendingPastDue(ctx, tid)
		if err != nil {
			log.Printf("[Delinquency Engine] Failed to list charges for tenant %s: %v", tid, err)
			continue
		}
		pendingCharges = append(pendingCharges, charges...)
	}

	if len(pendingCharges) == 0 {
		return result, nil
	}

	// 2. Process each charge
	for _, c := range pendingCharges {
		// Mark as overdue
		_ = c.MarkOverdue()
		result.ChargesMarkedOverdue++

		// Calculate late fees (per-contract override → global default fallback)
		lateFee, interest := s.rateForCharge(ctx, c)
		c.CalculateLateFees(lateFee, interest)
		result.LateFessCalculated++

		// Update charge with new status and fees
		if err := s.chargeRepo.Update(ctx, c); err != nil {
			log.Printf("[Delinquency Engine] Failed to update charge %s: %v", c.ID, err)
			continue
		}

		// Publish overdue event (typed contract — see pkg/events/contracts/financial_events.go).
		if s.eventBus != nil {
			event := contracts.ChargeOverdueEvent{
				EventIDVal: events.DeriveNotificationID(c.ID, "charge.overdue"),
				Data: contracts.ChargeOverdueEventPayload{
					ChargeID:    c.ID,
					ContractID:  c.ContractID,
					TenantID:    c.TenantID,
					DebtorID:    c.TenantPartyID,
					Amount:      c.Amount.Float(),
					TotalAmount: c.TotalAmount.Float(),
					DaysOverdue: c.DaysOverdue(),
					DueDate:     c.DueDate,
					Timestamp:   time.Now().UTC().Format(time.RFC3339),
				},
			}
			if err := s.eventBus.Publish(ctx, event); err != nil {
				log.Printf("[Delinquency Engine] Failed to publish overdue event for charge %s: %v", c.ID, err)
			}
		}

		// 3. Auto-create or update collection case if past threshold
		if c.DaysOverdue() >= s.config.AutoCreateCollectionAfterDays {
			if err := s.ensureCollectionCase(ctx, c, result); err != nil {
				log.Printf("[Delinquency Engine] Failed to ensure collection for charge %s: %v", c.ID, err)
			}
		}
	}

	return result, nil
}

// ensureCollectionCase creates a new collection case or adds the charge to an existing one
func (s *DelinquencyService) ensureCollectionCase(ctx context.Context, c *charge.Charge, result *ProcessResult) error {
	// Check if charge is already in a collection
	existing, err := s.collectionRepo.FindByChargeID(ctx, c.TenantID, c.ID)
	if err != nil {
		return err
	}

	if existing != nil {
		// Update existing collection
		existing.AddCharge(c.ID)

		// Recalculate: fetch all charges in this collection
		charges, err := s.chargeRepo.ListByIDs(ctx, c.TenantID, existing.ChargeIDs)
		if err == nil {
			totalDebt := 0.0
			maxDays := 0
			for _, ch := range charges {
				if ch.Status != charge.StatusPaid && ch.Status != charge.StatusCancelled {
					totalDebt += ch.TotalAmount.Float()
					days := ch.DaysOverdue()
					if days > maxDays {
						maxDays = days
					}
				}
			}
			existing.RecalculateDebt(totalDebt, maxDays)
		}

		if err := s.collectionRepo.Update(ctx, existing); err != nil {
			return err
		}
		result.CollectionsUpdated++
		return nil
	}

	// Check if debtor already has an active collection for this contract
	activeByDebtor, err := s.collectionRepo.FindActiveByDebtor(ctx, c.TenantPartyID, c.TenantID)
	if err != nil {
		return err
	}

	if activeByDebtor != nil && activeByDebtor.ContractID == c.ContractID {
		// Add charge to existing debtor collection
		activeByDebtor.AddCharge(c.ID)
		activeByDebtor.TotalDebt += c.TotalAmount.Float()
		if c.DaysOverdue() > activeByDebtor.DaysOverdue {
			activeByDebtor.DaysOverdue = c.DaysOverdue()
		}
		if err := s.collectionRepo.Update(ctx, activeByDebtor); err != nil {
			return err
		}
		result.CollectionsUpdated++
		return nil
	}

	// Create new collection case
	coll := collection.New(
		c.ContractID,
		c.TenantPartyID,
		c.TenantPartyID, // debtor_name - using ID as fallback, real name would come from CRM
		c.TenantID,
		c.TotalAmount.Float(),
		c.DaysOverdue(),
		[]string{c.ID},
	)

	if err := s.collectionRepo.Create(ctx, coll); err != nil {
		return err
	}
	result.CollectionsCreated++

	// Publish collection created event
	if s.eventBus != nil {
		event := CollectionCreatedEvent{
			CollectionID: coll.ID,
			ContractID:   c.ContractID,
			TenantID:     c.TenantID,
			DebtorID:     c.TenantPartyID,
			TotalDebt:    c.TotalAmount.Float(),
			DaysOverdue:  c.DaysOverdue(),
			ChargeCount:  1,
		}
		if err := s.eventBus.Publish(ctx, event); err != nil {
			log.Printf("[Delinquency Engine] Failed to publish collection event: %v", err)
		}
	}

	return nil
}

// ── Dashboard & Analytics ──

// GetDashboard returns the complete delinquency dashboard for a tenant
func (s *DelinquencyService) GetDashboard(ctx context.Context, tenantID string) (*DelinquencyDashboard, error) {
	dashboard := &DelinquencyDashboard{}

	// Get charge delinquency stats
	stats, err := s.chargeRepo.GetDelinquencyStats(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("failed to get delinquency stats: %w", err)
	}
	dashboard.Stats = stats

	// Get aging report
	aging, err := s.chargeRepo.AgingReport(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("failed to get aging report: %w", err)
	}
	dashboard.AgingReport = aging

	// Get collection stats
	collStats, err := s.collectionRepo.GetStats(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("failed to get collection stats: %w", err)
	}
	dashboard.CollectionStats = collStats

	// Fill in active collections count
	if stats != nil && collStats != nil {
		stats.ActiveCollections = collStats.Active
	}

	return dashboard, nil
}

// GetAgingReport returns the aging report for a tenant
func (s *DelinquencyService) GetAgingReport(ctx context.Context, tenantID string) ([]charge.AgingBucket, error) {
	return s.chargeRepo.AgingReport(ctx, tenantID)
}

// GetDelinquencyStats returns KPI stats for a tenant
func (s *DelinquencyService) GetDelinquencyStats(ctx context.Context, tenantID string) (*charge.DelinquencyStats, error) {
	stats, err := s.chargeRepo.GetDelinquencyStats(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	collStats, err := s.collectionRepo.GetStats(ctx, tenantID)
	if err == nil && collStats != nil {
		stats.ActiveCollections = collStats.Active
	}

	return stats, nil
}

// ProcessManualTrigger allows a manual trigger of the delinquency engine for a specific tenant
func (s *DelinquencyService) ProcessManualTrigger(ctx context.Context, tenantID string) (*ProcessResult, error) {
	result := &ProcessResult{ProcessedAt: time.Now()}

	// Get overdue charges for this tenant
	overdueCharges, err := s.chargeRepo.ListOverdue(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	for _, c := range overdueCharges {
		if c.Status == charge.StatusPending {
			_ = c.MarkOverdue()
			result.ChargesMarkedOverdue++
		}

		lateFee, interest := s.rateForCharge(ctx, c)
		c.CalculateLateFees(lateFee, interest)
		result.LateFessCalculated++

		if err := s.chargeRepo.Update(ctx, c); err != nil {
			log.Printf("[Delinquency Engine] Failed to update charge %s: %v", c.ID, err)
			continue
		}

		if c.DaysOverdue() >= s.config.AutoCreateCollectionAfterDays {
			if err := s.ensureCollectionCase(ctx, c, result); err != nil {
				log.Printf("[Delinquency Engine] Failed to ensure collection for charge %s: %v", c.ID, err)
			}
		}
	}

	return result, nil
}

// ResolveChargePayment handles when a charge gets paid, potentially resolving collection cases
func (s *DelinquencyService) ResolveChargePayment(ctx context.Context, tenantID, chargeID string) error {
	// Find collection containing this charge
	coll, err := s.collectionRepo.FindByChargeID(ctx, tenantID, chargeID)
	if err != nil || coll == nil {
		return err // No collection for this charge
	}

	// Check if all charges in collection are now paid
	charges, err := s.chargeRepo.ListByIDs(ctx, tenantID, coll.ChargeIDs)
	if err != nil {
		return err
	}

	allPaid := true
	totalDebt := 0.0
	maxDays := 0
	for _, c := range charges {
		if c.Status != charge.StatusPaid && c.Status != charge.StatusCancelled {
			allPaid = false
			totalDebt += c.TotalAmount.Float()
			days := c.DaysOverdue()
			if days > maxDays {
				maxDays = days
			}
		}
	}

	if allPaid {
		coll.Status = collection.StatusResolved
		coll.TotalDebt = 0
		action := collection.Action{
			Date:        time.Now(),
			Type:        "auto_resolved",
			Description: "Todas as cobranças foram pagas. Caso resolvido automaticamente.",
			UserID:      "system",
		}
		coll.Actions = append(coll.Actions, action)
	} else {
		coll.RecalculateDebt(totalDebt, maxDays)
	}

	return s.collectionRepo.Update(ctx, coll)
}

// CollectionCreatedEvent.EventID was previously a local method; the typed
// ChargeOverdueEvent is now aliased to contracts.ChargeOverdueEvent so its
// EventID lives in the shared package.
func (e CollectionCreatedEvent) EventID() string {
	return ""
}
