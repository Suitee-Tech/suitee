package service

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

type RentalChargeConfigService struct {
	repo       rental_charge_config.Repository
	chargeRepo rentalChargeConfigChargeRepo
	gateway    AbacatePayGateway
	crmClient  chargePartyLookup
	dealClient *clients.DealClient
	// tenantSettings (opcional) é consultado quando o caller passa
	// defaultDueDay = 0 — o tenant default substitui o "fallback ao dia
	// do startDate". Sem ele, mantém o comportamento legado.
	tenantSettings *TenantFinancialSettingsService
}

const defaultLeaseTermMonths = 30

type rentalChargeConfigChargeRepo interface {
	Create(ctx context.Context, c *charge.Charge) error
	Update(ctx context.Context, c *charge.Charge) error
	List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error)
}

func NewRentalChargeConfigService(repo rental_charge_config.Repository, chargeRepo rentalChargeConfigChargeRepo, gateway AbacatePayGateway, dealClient *clients.DealClient) *RentalChargeConfigService {
	return &RentalChargeConfigService{repo: repo, chargeRepo: chargeRepo, gateway: gateway, dealClient: dealClient}
}

// SetCrmClient wires the lead lookup used to resolve the payer when issuing
// rent-charge checkouts. Nil-safe: without it, checkouts are skipped and the
// charge persists with a PaymentError.
func (s *RentalChargeConfigService) SetCrmClient(crm chargePartyLookup) {
	s.crmClient = crm
}

// SetTenantSettings wires o tenantFinancialSettingsService — quando o
// caller passa defaultDueDay = 0 (ex.: contract.signed sem due_day no
// payload), o service consulta o tenant default antes do fallback global.
func (s *RentalChargeConfigService) SetTenantSettings(t *TenantFinancialSettingsService) {
	s.tenantSettings = t
}

// ensureRentalProducts get-or-creates the shared Abacate Pay products backing a
// rental's charges — one for the recurring monthly amount and one for the
// (pro-rata) first charge — persisting their ids on the config so every monthly
// checkout references the same product. Best-effort: on failure the charges
// fall back to ephemeral per-charge products. When BundledItems are present
// the recurring product price is MonthlyAmount + Σ enabled items so the
// checkout amount matches what the buildCharges path emits.
func (s *RentalChargeConfigService) ensureRentalProducts(ctx context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	if s.gateway == nil {
		return nil
	}
	changed := false
	totalMonthly := cfg.TotalMonthlyCents()
	if cfg.AbacateMonthlyProductID == "" {
		p, err := s.gateway.CreateProduct(ctx, abacate.ProductInput{
			ExternalID: fmt.Sprintf("rent-cfg-%s-monthly-r%d", cfg.ID, cfg.MonthlyProductRevision),
			Name:       "Aluguel + Encargos",
			PriceCents: totalMonthly,
			Currency:   "BRL",
		})
		if err != nil {
			return err
		}
		cfg.AbacateMonthlyProductID = p.ID
		changed = true
	}
	if cfg.AbacateFirstProductID == "" {
		firstAmount, err := rental_charge_config.CalculateFirstChargeAmount(cfg.StartDate, totalMonthly, cfg.FirstChargeType)
		if err != nil {
			return err
		}
		if firstAmount > 0 {
			p, err := s.gateway.CreateProduct(ctx, abacate.ProductInput{
				ExternalID: fmt.Sprintf("rent-cfg-%s-first-r%d", cfg.ID, cfg.MonthlyProductRevision),
				Name:       "Aluguel + Encargos (1ª cobrança)",
				PriceCents: firstAmount,
				Currency:   "BRL",
			})
			if err != nil {
				return err
			}
			cfg.AbacateFirstProductID = p.ID
			changed = true
		}
	}
	if changed {
		return s.repo.Update(ctx, cfg)
	}
	return nil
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
	// Substitui defaultDueDay zerado pelo tenant default — quando o caller
	// (ex.: contract.signed sem due_day no payload) não consegue resolver,
	// o tenant default vence sobre o fallback "dia do startDate".
	if defaultDueDay == 0 && s.tenantSettings != nil {
		if ts, err := s.tenantSettings.Get(ctx, tenantID); err == nil && ts != nil && ts.DefaultDueDay > 0 {
			defaultDueDay = ts.DefaultDueDay
		}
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

	if err := s.repo.Update(ctx, cfg); err != nil {
		return nil, err
	}
	if err := s.updateChargeDates(ctx, cfg, oldFirstChargeDate); err != nil {
		return nil, err
	}
	return cfg, nil
}

// UpdateBundledItems replaces the BundledItems slice on the config, bumps the
// product revision (so a fresh Abacate product is issued on the next
// ensureRentalProducts) and re-generates every PENDING charge whose due date
// is in the future. Charges already PAID or PARTIALLY_PAID are left
// untouched; CANCELLED ones too. The new revision flows into the
// source_event_id of regenerated charges so they don't collide with
// previously-emitted rows on the unique index.
func (s *RentalChargeConfigService) UpdateBundledItems(ctx context.Context, tenantID, configID string, items []rental_charge_config.BundledItem) (*rental_charge_config.RentalChargeConfig, int, error) {
	cfg, err := s.repo.GetByID(ctx, tenantID, configID)
	if err != nil {
		return nil, 0, err
	}
	if cfg == nil {
		return nil, 0, fmt.Errorf("rental charge config not found")
	}
	cfg.BundledItems = items
	cfg.MonthlyProductRevision++
	// Force a fresh Abacate product on next ensure call so the price matches
	// the new bundled total.
	cfg.AbacateMonthlyProductID = ""
	cfg.AbacateFirstProductID = ""
	if err := s.repo.Update(ctx, cfg); err != nil {
		return nil, 0, err
	}
	created, err := s.RegenerateFutureCharges(ctx, cfg)
	return cfg, created, err
}

// RegenerateFutureCharges cancels every PENDING charge of the config that
// has a future due date and re-emits a fresh charge for the same reference
// month with the current configuration (including bundled items). Returns
// how many new charges were created.
func (s *RentalChargeConfigService) RegenerateFutureCharges(ctx context.Context, cfg *rental_charge_config.RentalChargeConfig) (int, error) {
	if err := s.ensureRentalProducts(ctx, cfg); err != nil {
		logger.FromContext(ctx).Warn("regenerate: rental products not ensured", "error", err, "config_id", cfg.ID)
	}
	existing, err := s.listAllCharges(ctx, cfg.TenantID, cfg.ContractID)
	if err != nil {
		return 0, err
	}
	now := time.Now()
	pendingRefs := make(map[string]bool)
	for _, ch := range existing {
		if ch.Status != charge.StatusPending {
			continue
		}
		if !ch.DueDate.After(now) {
			continue
		}
		pendingRefs[ch.ReferenceMonth] = true
		_ = ch.Cancel()
		if err := s.chargeRepo.Update(ctx, ch); err != nil {
			return 0, err
		}
	}

	rebuilt, err := s.buildCharges(cfg)
	if err != nil {
		return 0, err
	}
	created := 0
	for _, ch := range rebuilt {
		if !pendingRefs[ch.ReferenceMonth] {
			continue
		}
		if err := s.createChargeWithPayment(ctx, ch); err != nil {
			return 0, err
		}
		created++
	}
	return created, nil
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

// BuildChargesPreview produces, in memory, the exact list of charges that
// would be created by CreateAndGenerateCharges for the given inputs — but
// without persisting, without contacting the gateway, and without
// touching the repository. Reused by FinancialPreviewService to render
// the "Financeiro (Prévia)" tab in the esteira.
//
// Each returned *charge.Charge carries the same SourceEventID it would
// receive in production (rental.<previewID>.first.r0 /
// rental.<previewID>.month.<YYYY-MM>.r0) so the preview matches the
// materialization 1:1 — useful for tests and for the UI to display a
// stable identifier per row across re-renders.
func (s *RentalChargeConfigService) BuildChargesPreview(
	contractID, tenantID, tenantPartyID, ownerID, propertyID string,
	startDate, endDate time.Time,
	firstChargeDate time.Time,
	firstChargeType rental_charge_config.FirstChargeType,
	defaultDueDay int,
	monthlyCents int64,
	bundledItems []rental_charge_config.BundledItem,
) ([]*charge.Charge, error) {
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:              "preview",
		TenantID:        tenantID,
		PropertyID:      propertyID,
		ContractID:      contractID,
		TenantPartyID:   tenantPartyID,
		OwnerID:         ownerID,
		StartDate:       startDate,
		EndDate:         endDate,
		FirstChargeDate: firstChargeDate,
		FirstChargeType: firstChargeType,
		DefaultDueDay:   defaultDueDay,
		MonthlyAmount:   monthlyCents,
		BundledItems:    bundledItems,
	}
	return s.buildCharges(cfg)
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

	// Ensure the shared Abacate Pay products exist before building charges so
	// each charge can reference them. Best-effort: a failure leaves the product
	// ids empty and charges fall back to ephemeral per-charge products.
	if err := s.ensureRentalProducts(ctx, cfg); err != nil {
		logger.FromContext(ctx).Warn("rental products not ensured", "error", err, "contract_id", contractID)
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
	totalMonthly := cfg.TotalMonthlyCents()
	firstAmount, err := rental_charge_config.CalculateFirstChargeAmount(cfg.StartDate, totalMonthly, cfg.FirstChargeType)
	if err != nil {
		return nil, err
	}

	startMonth := time.Date(cfg.StartDate.Year(), cfg.StartDate.Month(), 1, 0, 0, 0, 0, cfg.StartDate.Location())
	firstRefMonth := startMonth
	if cfg.FirstChargeType == rental_charge_config.NextMonthAccumulated {
		firstRefMonth = startMonth.AddDate(0, 1, 0)
	}

	desc := "Aluguel + Encargos"
	firstLineItems := buildBundledLineItems(cfg, firstAmount, totalMonthly)
	firstCharge, err := charge.NewWithLineItems(cfg.ContractID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, cfg.TenantID, charge.TypeRent, desc, monthKey(firstRefMonth), centsToFloat(firstAmount), cfg.FirstChargeDate, firstLineItems)
	if err != nil {
		return nil, err
	}
	firstCharge.AbacateProductID = cfg.AbacateFirstProductID
	firstCharge.SourceEventID = fmt.Sprintf("rental.%s.first.r%d", cfg.ID, cfg.MonthlyProductRevision)

	var out []*charge.Charge
	out = append(out, firstCharge)

	lastMonth := time.Date(cfg.EndDate.Year(), cfg.EndDate.Month(), 1, 0, 0, 0, 0, cfg.EndDate.Location())
	nextMonth := firstRefMonth.AddDate(0, 1, 0)
	monthlyLineItems := buildBundledLineItems(cfg, totalMonthly, totalMonthly)
	for m := nextMonth; !m.After(lastMonth); m = m.AddDate(0, 1, 0) {
		due := setDayOfMonth(m.Year(), m.Month(), cfg.DefaultDueDay, cfg.StartDate.Location())
		ch, err := charge.NewWithLineItems(cfg.ContractID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, cfg.TenantID, charge.TypeRent, desc, monthKey(m), centsToFloat(totalMonthly), due, monthlyLineItems)
		if err != nil {
			return nil, err
		}
		ch.AbacateProductID = cfg.AbacateMonthlyProductID
		ch.SourceEventID = fmt.Sprintf("rental.%s.month.%s.r%d", cfg.ID, monthKey(m), cfg.MonthlyProductRevision)
		out = append(out, ch)
	}

	return out, nil
}

// buildBundledLineItems splits a charge total into discriminated line items
// (base rent + each enabled bundled item) for display. Returns nil when
// BundledItems is empty, which signals charge.NewWithLineItems to leave
// LineItems unset (legacy behavior). chargeCents is the actual charge total
// (may differ from monthlyTotal for the pro-rata first charge); we
// rescale each item proportionally with the rounding residual absorbed
// by the base item so the sum stays exact.
func buildBundledLineItems(cfg *rental_charge_config.RentalChargeConfig, chargeCents, monthlyTotal int64) []charge.LineItem {
	enabled := cfg.EnabledBundledItems()
	if len(enabled) == 0 || monthlyTotal == 0 {
		return nil
	}
	items := make([]charge.LineItem, 0, len(enabled)+1)
	var allocated int64
	// Each bundled item scales with the charge/monthly ratio so a half-month
	// pro-rata first charge ends up with half-condomínio and half-rent.
	for _, it := range enabled {
		scaled := (it.AmountCents * chargeCents) / monthlyTotal
		items = append(items, charge.LineItem{
			Description: it.Description,
			AmountCents: scaled,
			SourceType:  "rental_bundled_item",
			SourceID:    it.Key,
		})
		allocated += scaled
	}
	baseAmount := chargeCents - allocated
	if baseAmount <= 0 {
		baseAmount = 0
	}
	// Prepend the base rent so the customer always sees "Aluguel" first.
	return append([]charge.LineItem{{
		Description: "Aluguel",
		AmountCents: baseAmount,
		SourceType:  "rental_base",
		SourceID:    cfg.ID,
	}}, items...)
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
	// Best-effort Abacate Pay checkout. The charge carries a shared rental
	// product id (set by buildCharges); issueChargeCheckout reuses it. A
	// failure is recorded on charge.PaymentError so the charge still persists.
	_ = issueChargeCheckout(ctx, s.gateway, s.crmClient, c)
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
