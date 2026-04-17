package service

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-financial/internal/domain"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

type RentalChargeConfigService struct {
	db         *database.MongoDB
	repo       rental_charge_config.Repository
	chargeRepo rentalChargeConfigChargeRepo
	paymentSvc *PaymentService
	dealClient *clients.DealClient
}

const defaultLeaseTermMonths = 30

type rentalChargeConfigChargeRepo interface {
	Create(ctx context.Context, c *charge.Charge) error
	Update(ctx context.Context, c *charge.Charge) error
	List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error)
}

func NewRentalChargeConfigService(db *database.MongoDB, repo rental_charge_config.Repository, chargeRepo rentalChargeConfigChargeRepo, paymentSvc *PaymentService, dealClient *clients.DealClient) *RentalChargeConfigService {
	return &RentalChargeConfigService{db: db, repo: repo, chargeRepo: chargeRepo, paymentSvc: paymentSvc, dealClient: dealClient}
}

func (s *RentalChargeConfigService) CreateAndGenerateCharges(
	ctx context.Context,
	contractID, tenantID, tenantPartyID, ownerID, propertyID string,
	startDate, endDate time.Time,
	firstChargeDate time.Time,
	firstChargeType rental_charge_config.FirstChargeType,
	defaultDueDay int,
	monthlyAmount int64,
) (*rental_charge_config.RentalChargeConfig, int, error) {
	startDate, endDate = s.normalizeWithContract(ctx, tenantID, contractID, startDate, endDate)

	if s.db != nil {
		var outCfg *rental_charge_config.RentalChargeConfig
		var created int
		err := s.db.WithTransaction(ctx, func(txCtx context.Context) error {
			cfg, count, err := s.createAndGenerate(txCtx, contractID, tenantID, tenantPartyID, ownerID, propertyID, startDate, endDate, firstChargeDate, firstChargeType, defaultDueDay, monthlyAmount)
			if err != nil {
				return err
			}
			outCfg = cfg
			created = count
			return nil
		})
		return outCfg, created, err
	}

	return s.createAndGenerate(ctx, contractID, tenantID, tenantPartyID, ownerID, propertyID, startDate, endDate, firstChargeDate, firstChargeType, defaultDueDay, monthlyAmount)
}

func (s *RentalChargeConfigService) UpdateConfig(ctx context.Context, tenantID, configID string, firstChargeDate time.Time, defaultDueDay int) (*rental_charge_config.RentalChargeConfig, error) {
	cfg, err := s.repo.GetByID(ctx, tenantID, configID)
	if err != nil {
		return nil, err
	}
	if cfg == nil {
		return nil, fmt.Errorf("rental charge config not found")
	}
	if !cfg.CanBeEdited() {
		return nil, fmt.Errorf("first charge already paid")
	}
	if defaultDueDay < 1 || defaultDueDay > 31 {
		return nil, errors.New("default_due_day must be between 1 and 31")
	}

	oldFirstChargeDate := cfg.FirstChargeDate
	cfg.FirstChargeDate = firstChargeDate
	cfg.DefaultDueDay = defaultDueDay

	if s.db != nil {
		err := s.db.WithTransaction(ctx, func(txCtx context.Context) error {
			if err := s.repo.Update(txCtx, cfg); err != nil {
				return err
			}
			return s.updateChargeDates(txCtx, cfg, oldFirstChargeDate)
		})
		return cfg, err
	}

	if err := s.repo.Update(ctx, cfg); err != nil {
		return nil, err
	}
	if err := s.updateChargeDates(ctx, cfg, oldFirstChargeDate); err != nil {
		return nil, err
	}
	return cfg, nil
}

func (s *RentalChargeConfigService) MarkFirstChargePaid(ctx context.Context, tenantID, configID string) error {
	cfg, err := s.repo.GetByID(ctx, tenantID, configID)
	if err != nil {
		return err
	}
	if cfg == nil {
		return fmt.Errorf("rental charge config not found")
	}
	if cfg.FirstChargePaid {
		return nil
	}
	cfg.FirstChargePaid = true
	return s.repo.Update(ctx, cfg)
}

func (s *RentalChargeConfigService) GetByID(ctx context.Context, tenantID, id string) (*rental_charge_config.RentalChargeConfig, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *RentalChargeConfigService) GetByContractID(ctx context.Context, tenantID, contractID string) (*rental_charge_config.RentalChargeConfig, error) {
	return s.repo.GetByContractID(ctx, tenantID, contractID)
}

func (s *RentalChargeConfigService) GenerateChargesByID(ctx context.Context, tenantID, configID string) (int, error) {
	cfg, err := s.repo.GetByID(ctx, tenantID, configID)
	if err != nil {
		return 0, err
	}
	if cfg == nil {
		return 0, fmt.Errorf("rental charge config not found")
	}
	_, created, err := s.CreateAndGenerateCharges(ctx, cfg.ContractID, cfg.TenantID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, cfg.StartDate, cfg.EndDate, cfg.FirstChargeDate, cfg.FirstChargeType, cfg.DefaultDueDay, cfg.MonthlyAmount)
	return created, err
}

func (s *RentalChargeConfigService) createAndGenerate(
	ctx context.Context,
	contractID, tenantID, tenantPartyID, ownerID, propertyID string,
	startDate, endDate time.Time,
	firstChargeDate time.Time,
	firstChargeType rental_charge_config.FirstChargeType,
	defaultDueDay int,
	monthlyAmount int64,
) (*rental_charge_config.RentalChargeConfig, int, error) {
	existingCfg, err := s.repo.GetByContractID(ctx, tenantID, contractID)
	if err != nil {
		return nil, 0, err
	}

	if existingCfg != nil {
		if err := s.ValidateContractConsistency(ctx, existingCfg); err != nil {
			logger.FromContext(ctx).Warn("contract/config mismatch", "error", err, "contract_id", contractID)
		}
	}

	_, total, err := s.chargeRepo.List(ctx, tenantID, contractID, "", "", 1, 0)
	if err == nil && total > 0 {
		if existingCfg != nil {
			return existingCfg, 0, nil
		}
		return nil, 0, nil
	}

	cfg := existingCfg
	if cfg == nil {
		cfg, err = rental_charge_config.New(tenantID, propertyID, contractID, tenantPartyID, ownerID, startDate, endDate, firstChargeDate, firstChargeType, defaultDueDay, monthlyAmount)
		if err != nil {
			return nil, 0, err
		}
		if err := s.repo.Create(ctx, cfg); err != nil {
			return nil, 0, err
		}
	}

	if err := s.ValidateContractConsistency(ctx, cfg); err != nil {
		logger.FromContext(ctx).Warn("contract/config mismatch", "error", err, "contract_id", contractID)
	}

	charges, err := s.buildCharges(cfg)
	if err != nil {
		return nil, 0, err
	}
	for _, ch := range charges {
		if err := s.createChargeWithPayment(ctx, ch); err != nil {
			return nil, 0, err
		}
	}
	return cfg, len(charges), nil
}

func (s *RentalChargeConfigService) buildCharges(cfg *rental_charge_config.RentalChargeConfig) ([]*charge.Charge, error) {
	firstAmount, err := rental_charge_config.CalculateFirstChargeAmount(cfg.StartDate, cfg.MonthlyAmount, cfg.FirstChargeType)
	if err != nil {
		return nil, err
	}

	startMonth := time.Date(cfg.StartDate.Year(), cfg.StartDate.Month(), 1, 0, 0, 0, 0, cfg.StartDate.Location())
	firstRefMonth := startMonth
	if cfg.FirstChargeType == rental_charge_config.NextMonthAccumulated {
		firstRefMonth = startMonth.AddDate(0, 1, 0)
	}

	desc := "Aluguel + Encargos"
	firstCharge, err := charge.New(cfg.ContractID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, cfg.TenantID, charge.TypeRent, desc, monthKey(firstRefMonth), centsToFloat(firstAmount), cfg.FirstChargeDate)
	if err != nil {
		return nil, err
	}

	var out []*charge.Charge
	out = append(out, firstCharge)

	lastMonth := time.Date(cfg.EndDate.Year(), cfg.EndDate.Month(), 1, 0, 0, 0, 0, cfg.EndDate.Location())
	nextMonth := firstRefMonth.AddDate(0, 1, 0)
	for m := nextMonth; !m.After(lastMonth); m = m.AddDate(0, 1, 0) {
		due := setDayOfMonth(m.Year(), m.Month(), cfg.DefaultDueDay, cfg.StartDate.Location())
		ch, err := charge.New(cfg.ContractID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, cfg.TenantID, charge.TypeRent, desc, monthKey(m), centsToFloat(cfg.MonthlyAmount), due)
		if err != nil {
			return nil, err
		}
		out = append(out, ch)
	}

	return out, nil
}

func (s *RentalChargeConfigService) ValidateContractConsistency(ctx context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	if s.dealClient == nil || cfg == nil {
		return nil
	}

	c, err := s.dealClient.GetContract(ctx, cfg.TenantID, cfg.ContractID)
	if err != nil {
		return err
	}

	contractType := strings.ToLower(strings.TrimSpace(c.Type))
	if contractType != "locacao" && contractType != "locação" {
		return fmt.Errorf("contract type is not locacao: %s", c.Type)
	}

	contractStart := c.StartDate
	contractEnd := c.EndDate
	if contractEnd == nil {
		d := contractStart.AddDate(0, defaultLeaseTermMonths, 0)
		contractEnd = &d
	}

	updated := false
	if !sameDay(cfg.StartDate, contractStart) {
		cfg.StartDate = contractStart
		updated = true
	}
	if contractEnd != nil && !sameDay(cfg.EndDate, *contractEnd) {
		cfg.EndDate = *contractEnd
		updated = true
	}

	if updated {
		if err := s.repo.Update(ctx, cfg); err != nil {
			return err
		}
		return fmt.Errorf("config dates adjusted to match contract")
	}

	return nil
}

func (s *RentalChargeConfigService) normalizeWithContract(ctx context.Context, tenantID, contractID string, startDate, endDate time.Time) (time.Time, time.Time) {
	if s.dealClient == nil {
		if endDate.IsZero() {
			endDate = startDate.AddDate(0, defaultLeaseTermMonths, 0)
		}
		return startDate, endDate
	}

	c, err := s.dealClient.GetContract(ctx, tenantID, contractID)
	if err != nil {
		if endDate.IsZero() {
			endDate = startDate.AddDate(0, defaultLeaseTermMonths, 0)
		}
		return startDate, endDate
	}

	if strings.ToLower(strings.TrimSpace(c.Type)) == "locacao" || strings.ToLower(strings.TrimSpace(c.Type)) == "locação" {
		startDate = c.StartDate
		if c.EndDate != nil {
			endDate = *c.EndDate
		} else {
			endDate = startDate.AddDate(0, defaultLeaseTermMonths, 0)
		}
	}

	if endDate.IsZero() {
		endDate = startDate.AddDate(0, defaultLeaseTermMonths, 0)
	}
	if endDate.Before(startDate) {
		endDate = startDate
	}

	return startDate, endDate
}

func (s *RentalChargeConfigService) updateChargeDates(ctx context.Context, cfg *rental_charge_config.RentalChargeConfig, oldFirstChargeDate time.Time) error {
	charges, err := s.listAllCharges(ctx, cfg.TenantID, cfg.ContractID)
	if err != nil {
		return err
	}

	for _, ch := range charges {
		if ch.Status == charge.StatusPaid || ch.Status == charge.StatusCancelled {
			continue
		}
		if sameDay(ch.DueDate, oldFirstChargeDate) {
			ch.DueDate = cfg.FirstChargeDate
			if err := s.chargeRepo.Update(ctx, ch); err != nil {
				return err
			}
			continue
		}

		ref, err := parseMonthKey(ch.ReferenceMonth, cfg.StartDate.Location())
		if err != nil {
			continue
		}
		newDue := setDayOfMonth(ref.Year(), ref.Month(), cfg.DefaultDueDay, cfg.StartDate.Location())
		if !sameDay(ch.DueDate, newDue) {
			ch.DueDate = newDue
			if err := s.chargeRepo.Update(ctx, ch); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *RentalChargeConfigService) listAllCharges(ctx context.Context, tenantID, contractID string) ([]*charge.Charge, error) {
	var all []*charge.Charge
	var offset int64
	limit := int64(200)
	for {
		items, total, err := s.chargeRepo.List(ctx, tenantID, contractID, "", "", limit, offset)
		if err != nil {
			return nil, err
		}
		all = append(all, items...)
		offset += int64(len(items))
		if offset >= total || len(items) == 0 {
			break
		}
	}
	return all, nil
}

func (s *RentalChargeConfigService) createChargeWithPayment(ctx context.Context, c *charge.Charge) error {
	if s.paymentSvc != nil {
		req := domain.CreatePaymentRequest{
			Amount:      c.TotalAmount.Cents(),
			Method:      domain.PaymentMethodPix,
			Description: c.Description,
			Customer: domain.PaymentCustomer{
				Name:  c.TenantPartyID,
				Email: "tenant@example.com",
				TaxID: "00000000000",
			},
		}

		pay, err := s.paymentSvc.CreatePayment(ctx, c.TenantID, req)
		if err == nil && pay != nil {
			c.PaymentID = pay.TransactionID
			c.PaymentURL = pay.PaymentURL
		}
	}

	return s.chargeRepo.Create(ctx, c)
}

func centsToFloat(cents int64) float64 {
	return float64(cents) / 100
}

func monthKey(d time.Time) string {
	return d.Format("2006-01")
}

func parseMonthKey(s string, loc *time.Location) (time.Time, error) {
	parts := strings.Split(s, "-")
	if len(parts) != 2 {
		return time.Time{}, errors.New("invalid reference_month")
	}
	y, err := strconv.Atoi(parts[0])
	if err != nil {
		return time.Time{}, err
	}
	m, err := strconv.Atoi(parts[1])
	if err != nil {
		return time.Time{}, err
	}
	return time.Date(y, time.Month(m), 1, 0, 0, 0, 0, loc), nil
}

func sameDay(a, b time.Time) bool {
	ay, am, ad := a.Date()
	by, bm, bd := b.Date()
	return ay == by && am == bm && ad == bd
}

func setDayOfMonth(year int, month time.Month, day int, loc *time.Location) time.Time {
	last := time.Date(year, month+1, 0, 0, 0, 0, 0, loc).Day()
	if day > last {
		day = last
	}
	return time.Date(year, month, day, 0, 0, 0, 0, loc)
}
