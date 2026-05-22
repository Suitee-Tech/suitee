package service

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/distribution"
)

// CoBrokerageBroker is one broker participating in a deal's commission split.
type CoBrokerageBroker struct {
	BrokerID   string
	BrokerName string
	Role       string
	Percentage float64 // share of the deal commission; 0 falls back to role defaults
}

// DistributionService computes co-brokerage commission splits and franchise
// royalties as trackable obligations ("Distribuição Programada"). Abacate Pay
// v2 cannot pay third parties, so obligations are settled manually. The service
// also runs a scheduler that emits royalty distributions on cadence.
type DistributionService struct {
	distRepo    distribution.DistributionRepository
	royaltyRepo distribution.RoyaltyAgreementRepository

	interval time.Duration
	mu       sync.Mutex
	running  bool
	stopCh   chan struct{}
}

func NewDistributionService(distRepo distribution.DistributionRepository, royaltyRepo distribution.RoyaltyAgreementRepository) *DistributionService {
	return &DistributionService{
		distRepo:    distRepo,
		royaltyRepo: royaltyRepo,
		interval:    6 * time.Hour,
		stopCh:      make(chan struct{}),
	}
}

// CreateCoBrokerageSplit splits a deal's commission among the participating
// brokers and records each share as a payable obligation. A broker with a zero
// percentage falls back to the per-role default (captador/visitador/fechamento).
// Returns (nil, nil) when there is nothing to split.
func (s *DistributionService) CreateCoBrokerageSplit(ctx context.Context, tenantID, dealID, contractID, refMonth string, commissionTotalCents int64, brokers []CoBrokerageBroker) (*distribution.Distribution, error) {
	if commissionTotalCents <= 0 || len(brokers) == 0 {
		return nil, nil
	}
	items := make([]distribution.Item, 0, len(brokers))
	for _, b := range brokers {
		pct := b.Percentage
		if pct <= 0 {
			pct = commission.PercentageFor(nil, commission.Role(b.Role))
		}
		if pct <= 0 {
			continue
		}
		share := int64(float64(commissionTotalCents) * pct / 100.0)
		if share <= 0 {
			continue
		}
		items = append(items, distribution.Item{
			PayeeType:   distribution.PayeeBroker,
			PayeeID:     b.BrokerID,
			PayeeName:   b.BrokerName,
			Role:        b.Role,
			AmountCents: share,
		})
	}
	if len(items) == 0 {
		return nil, nil
	}
	d, err := distribution.New(tenantID, distribution.KindCoBrokerage, "deal",
		firstNonEmptyStr(dealID, contractID), refMonth, "Comissão de co-corretagem", items)
	if err != nil {
		return nil, err
	}
	if err := s.distRepo.Create(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DistributionService) GetDistribution(ctx context.Context, tenantID, id string) (*distribution.Distribution, error) {
	d, err := s.distRepo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, fmt.Errorf("distribution not found")
	}
	return d, nil
}

func (s *DistributionService) ListDistributions(ctx context.Context, tenantID, kind, status string, limit, offset int64) ([]*distribution.Distribution, int64, error) {
	return s.distRepo.List(ctx, tenantID, kind, status, limit, offset)
}

// MarkItemPaid settles one obligation manually ("baixa manual").
func (s *DistributionService) MarkItemPaid(ctx context.Context, tenantID, distributionID, itemID, actor, note string) (*distribution.Distribution, error) {
	d, err := s.distRepo.GetByID(ctx, tenantID, distributionID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, fmt.Errorf("distribution not found")
	}
	if err := d.MarkItemPaid(itemID, actor, note); err != nil {
		return nil, err
	}
	if err := s.distRepo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

// CreateRoyaltyAgreement registers a recurring franchise-royalty obligation.
func (s *DistributionService) CreateRoyaltyAgreement(ctx context.Context, tenantID, franchisorName, franchisorID string, amountCents int64, cadence string, firstRunAt time.Time) (*distribution.RoyaltyAgreement, error) {
	a, err := distribution.NewRoyaltyAgreement(tenantID, franchisorName, franchisorID, amountCents, distribution.Cadence(cadence), firstRunAt)
	if err != nil {
		return nil, err
	}
	if err := s.royaltyRepo.Create(ctx, a); err != nil {
		return nil, err
	}
	return a, nil
}

func (s *DistributionService) GetRoyaltyAgreement(ctx context.Context, tenantID, id string) (*distribution.RoyaltyAgreement, error) {
	a, err := s.royaltyRepo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if a == nil {
		return nil, fmt.Errorf("royalty agreement not found")
	}
	return a, nil
}

func (s *DistributionService) ListRoyaltyAgreements(ctx context.Context, tenantID string, limit, offset int64) ([]*distribution.RoyaltyAgreement, int64, error) {
	return s.royaltyRepo.List(ctx, tenantID, limit, offset)
}

// DeactivateRoyaltyAgreement stops an agreement from generating distributions.
func (s *DistributionService) DeactivateRoyaltyAgreement(ctx context.Context, tenantID, id string) error {
	a, err := s.royaltyRepo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if a == nil {
		return fmt.Errorf("royalty agreement not found")
	}
	a.Deactivate()
	return s.royaltyRepo.Update(ctx, a)
}

// Start launches the royalty scheduler: a ticker that emits a Distribution for
// each royalty agreement whose next run is due. Mirrors the reminder engine.
func (s *DistributionService) Start() {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return
	}
	s.running = true
	s.mu.Unlock()

	go func() {
		slog.Info("distribution scheduler started", "interval", s.interval.String())
		s.runDueRoyalties()
		ticker := time.NewTicker(s.interval)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				s.runDueRoyalties()
			case <-s.stopCh:
				slog.Info("distribution scheduler stopped")
				return
			}
		}
	}()
}

// Stop halts the scheduler.
func (s *DistributionService) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.running {
		return
	}
	s.running = false
	close(s.stopCh)
}

// runDueRoyalties emits one royalty Distribution per due agreement and advances
// each agreement's schedule. Best-effort per agreement.
func (s *DistributionService) runDueRoyalties() {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	agreements, err := s.royaltyRepo.ListDue(ctx)
	if err != nil {
		slog.Error("distribution scheduler: list due royalty agreements failed", "error", err)
		return
	}
	for _, a := range agreements {
		if err := s.emitRoyaltyDistribution(ctx, a); err != nil {
			slog.Error("distribution scheduler: emit royalty distribution failed",
				"agreement_id", a.ID, "tenant_id", a.TenantID, "error", err)
		}
	}
}

func (s *DistributionService) emitRoyaltyDistribution(ctx context.Context, a *distribution.RoyaltyAgreement) error {
	refMonth := a.NextRunAt.Format("2006-01")
	item := distribution.Item{
		PayeeType:   distribution.PayeeFranchisor,
		PayeeID:     a.FranchisorID,
		PayeeName:   a.FranchisorName,
		AmountCents: a.AmountCents,
	}
	d, err := distribution.New(a.TenantID, distribution.KindFranchiseRoyalty, "royalty_agreement",
		a.ID, refMonth, "Royalty de franquia — "+a.FranchisorName, []distribution.Item{item})
	if err != nil {
		return err
	}
	if err := s.distRepo.Create(ctx, d); err != nil {
		return err
	}
	a.Advance()
	return s.royaltyRepo.Update(ctx, a)
}
