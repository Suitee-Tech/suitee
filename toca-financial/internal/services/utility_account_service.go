package services

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/utility_account"
)

type bundledChargeSyncer interface {
	SyncPendingChargesForContract(ctx context.Context, tenantID, contractID string) error
}

type bundledAccountStateSyncer interface {
	SyncBundledAccountState(ctx context.Context, tenantID, contractID, bundledItemKey string, applyProRata *bool) error
}

type UtilityAccountService struct {
	repo        utility_account.Repository
	rentalRepo  rental.Repository
	bundledSync bundledChargeSyncer
	db          *database.PostgresDB
}

func NewUtilityAccountService(repo utility_account.Repository) *UtilityAccountService {
	return &UtilityAccountService{repo: repo}
}

// WithDB wires Postgres transaction support so UtilityAccount writes and bundled
// pending charge regeneration commit or roll back together.
func (s *UtilityAccountService) WithDB(db *database.PostgresDB) *UtilityAccountService {
	s.db = db
	return s
}

// WithBundledChargeSync refreshes future PENDING rental charges whenever a
// BUNDLED UtilityAccount is created, updated or deleted.
func (s *UtilityAccountService) WithBundledChargeSync(syncer bundledChargeSyncer) *UtilityAccountService {
	s.bundledSync = syncer
	return s
}

// WithRentalRepo lets ListByContract traverse superseded contract IDs along a
// rental's amendment chain so utilities configured before an amendment remain
// visible on the active contract.
func (s *UtilityAccountService) WithRentalRepo(repo rental.Repository) *UtilityAccountService {
	s.rentalRepo = repo
	return s
}

type CreateUtilityAccountInput struct {
	ContractID       string
	PropertyID       string
	Type             utility_account.Type
	Provider         string
	AccountNumber    string
	ResponsibleParty utility_account.ResponsibleParty
	EstimatedAmount  int64
	PaymentMethod    string
	AutoPayEnabled   bool
	DueDay           int
	NextDueDate      *time.Time
	Notes            string
	BillingMode      utility_account.BillingMode
	BundledItemKey   string
	ApplyProRata     *bool
}

func (s *UtilityAccountService) Create(ctx context.Context, tenantID string, in CreateUtilityAccountInput) (*utility_account.UtilityAccount, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id required")
	}
	a, err := utility_account.New(tenantID, in.ContractID, in.PropertyID, in.Type, in.Provider, in.AccountNumber, in.ResponsibleParty, in.EstimatedAmount)
	if err != nil {
		return nil, err
	}
	a.PaymentMethod = strings.TrimSpace(in.PaymentMethod)
	a.AutoPayEnabled = in.AutoPayEnabled
	if in.DueDay > 0 && in.DueDay <= 31 {
		a.DueDay = in.DueDay
	}
	a.NextDueDate = in.NextDueDate
	a.Notes = strings.TrimSpace(in.Notes)
	billingMode := in.BillingMode
	if billingMode == "" {
		billingMode = utility_account.BillingModeInformational
	}
	if err := utility_account.ValidateBillingMode(billingMode); err != nil {
		return nil, err
	}
	bundledItemKey := strings.TrimSpace(in.BundledItemKey)
	if billingMode == utility_account.BillingModeBundled && bundledItemKey == "" {
		return nil, errors.New("bundled_item_key is required for BUNDLED billing mode")
	}
	if billingMode != utility_account.BillingModeBundled {
		bundledItemKey = ""
	}
	a.BillingMode = billingMode
	a.BundledItemKey = bundledItemKey
	if a.SupportsProRataConfig() && in.ApplyProRata != nil {
		val := *in.ApplyProRata
		a.ApplyProRata = &val
	}

	err = s.runInTx(ctx, func(txCtx context.Context) error {
		if err := s.repo.Create(txCtx, a); err != nil {
			return err
		}
		if a.BillingMode == utility_account.BillingModeBundled && s.bundledSync != nil {
			return s.syncAffectedContracts(txCtx, tenantID, a.ContractID, a.BundledItemKey, a.ApplyProRata)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return a, nil
}

type UpdateUtilityAccountInput struct {
	Provider         *string
	AccountNumber    *string
	ResponsibleParty *utility_account.ResponsibleParty
	EstimatedAmount  *int64
	PaymentMethod    *string
	AutoPayEnabled   *bool
	DueDay           *int
	NextDueDate      *time.Time
	LastPaymentDate  *time.Time
	Status           *utility_account.Status
	Notes            *string
	BillingMode      *utility_account.BillingMode
	BundledItemKey   *string
	ApplyProRata     *bool
}

func (s *UtilityAccountService) Update(ctx context.Context, tenantID, id string, in UpdateUtilityAccountInput) (*utility_account.UtilityAccount, error) {
	var updated *utility_account.UtilityAccount
	err := s.runInTx(ctx, func(txCtx context.Context) error {
		a, err := s.repo.GetByID(txCtx, tenantID, id)
		if err != nil {
			return err
		}
		if a == nil {
			return errors.New("utility account not found")
		}
		wasBundled := a.BillingMode == utility_account.BillingModeBundled
		if in.Provider != nil && strings.TrimSpace(*in.Provider) != "" {
			a.Provider = strings.TrimSpace(*in.Provider)
		}
		if in.AccountNumber != nil {
			a.AccountNumber = strings.TrimSpace(*in.AccountNumber)
		}
		if in.ResponsibleParty != nil {
			if err := utility_account.ValidateResponsible(*in.ResponsibleParty); err != nil {
				return err
			}
			a.ResponsibleParty = *in.ResponsibleParty
		}
		if in.EstimatedAmount != nil && *in.EstimatedAmount >= 0 {
			a.EstimatedAmount = *in.EstimatedAmount
		}
		if in.PaymentMethod != nil {
			a.PaymentMethod = strings.TrimSpace(*in.PaymentMethod)
		}
		if in.AutoPayEnabled != nil {
			a.AutoPayEnabled = *in.AutoPayEnabled
		}
		if in.DueDay != nil && *in.DueDay > 0 && *in.DueDay <= 31 {
			a.DueDay = *in.DueDay
		}
		if in.NextDueDate != nil {
			a.NextDueDate = in.NextDueDate
		}
		if in.LastPaymentDate != nil {
			a.LastPaymentDate = in.LastPaymentDate
		}
		if in.Status != nil && (*in.Status == utility_account.StatusActive || *in.Status == utility_account.StatusInactive) {
			a.Status = *in.Status
		}
		if in.Notes != nil {
			a.Notes = strings.TrimSpace(*in.Notes)
		}
		if a.BillingMode == "" {
			a.BillingMode = utility_account.BillingModeInformational
		}
		if in.BillingMode != nil {
			if err := utility_account.ValidateBillingMode(*in.BillingMode); err != nil {
				return err
			}
			a.BillingMode = *in.BillingMode
			if a.BillingMode == "" {
				a.BillingMode = utility_account.BillingModeInformational
			}
		}
		if in.BundledItemKey != nil {
			a.BundledItemKey = strings.TrimSpace(*in.BundledItemKey)
		}
		if a.BillingMode == utility_account.BillingModeBundled && a.BundledItemKey == "" {
			return errors.New("bundled_item_key is required for BUNDLED billing mode")
		}
		if a.BillingMode != utility_account.BillingModeBundled {
			a.BundledItemKey = ""
		}
		if !a.SupportsProRataConfig() {
			a.ApplyProRata = nil
		} else if in.ApplyProRata != nil {
			val := *in.ApplyProRata
			a.ApplyProRata = &val
		}
		if err := s.repo.Update(txCtx, a); err != nil {
			return err
		}
		if (wasBundled || a.BillingMode == utility_account.BillingModeBundled) && s.bundledSync != nil {
			syncKey := a.BundledItemKey
			var syncProRata *bool
			if a.SupportsProRataConfig() {
				syncProRata = a.ApplyProRata
			}
			if syncErr := s.syncAffectedContracts(txCtx, tenantID, a.ContractID, syncKey, syncProRata); syncErr != nil {
				return syncErr
			}
		}
		updated = a
		return nil
	})
	if err != nil {
		return nil, err
	}
	return updated, nil
}

func (s *UtilityAccountService) ListByContract(ctx context.Context, tenantID, contractID string) ([]*utility_account.UtilityAccount, error) {
	items, err := s.repo.ListByContract(ctx, tenantID, contractID)
	if err != nil || s.rentalRepo == nil || strings.TrimSpace(contractID) == "" {
		return items, err
	}
	r, rErr := s.rentalRepo.GetByContractID(ctx, tenantID, contractID)
	if rErr != nil || r == nil || len(r.PreviousContractIDs) == 0 {
		return items, nil
	}
	seen := make(map[string]struct{}, len(items))
	for _, item := range items {
		if item != nil {
			seen[item.ID] = struct{}{}
		}
	}
	for _, prevID := range r.PreviousContractIDs {
		prevID = strings.TrimSpace(prevID)
		if prevID == "" || prevID == contractID {
			continue
		}
		prevItems, prevErr := s.repo.ListByContract(ctx, tenantID, prevID)
		if prevErr != nil {
			continue
		}
		for _, item := range prevItems {
			if item == nil {
				continue
			}
			if _, ok := seen[item.ID]; ok {
				continue
			}
			seen[item.ID] = struct{}{}
			items = append(items, item)
		}
	}
	return items, nil
}

func (s *UtilityAccountService) GetByID(ctx context.Context, tenantID, id string) (*utility_account.UtilityAccount, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *UtilityAccountService) Delete(ctx context.Context, tenantID, id string) error {
	return s.runInTx(ctx, func(txCtx context.Context) error {
		var existing *utility_account.UtilityAccount
		if s.bundledSync != nil {
			existing, _ = s.repo.GetByID(txCtx, tenantID, id)
		}
		if err := s.repo.Delete(txCtx, tenantID, id); err != nil {
			return err
		}
		if existing != nil && existing.BillingMode == utility_account.BillingModeBundled && s.bundledSync != nil {
			return s.syncAffectedContracts(txCtx, tenantID, existing.ContractID, "", nil)
		}
		return nil
	})
}

// SyncApplyProRataFromBundledItems mirrors explicit ApplyProRata toggles saved on
// RentalChargeConfig.BundledItems back onto active tenant/agency BUNDLED accounts.
func (s *UtilityAccountService) SyncApplyProRataFromBundledItems(ctx context.Context, tenantID, contractID string, items []rental_charge_config.BundledItem) error {
	if s == nil || s.repo == nil || strings.TrimSpace(contractID) == "" || len(items) == 0 {
		return nil
	}
	byKey := make(map[string]rental_charge_config.BundledItem, len(items))
	for _, it := range items {
		k := strings.ToLower(strings.TrimSpace(it.Key))
		if k != "" {
			byKey[k] = it
		}
	}
	accounts, err := s.ListByContract(ctx, tenantID, contractID)
	if err != nil {
		return err
	}
	for _, acc := range accounts {
		if !acc.SupportsProRataConfig() {
			continue
		}
		it, ok := byKey[strings.ToLower(strings.TrimSpace(acc.BundledItemKey))]
		if !ok || it.ApplyProRata == nil {
			continue
		}
		if acc.ApplyProRata != nil && *acc.ApplyProRata == *it.ApplyProRata {
			continue
		}
		val := *it.ApplyProRata
		acc.ApplyProRata = &val
		if err := s.repo.Update(ctx, acc); err != nil {
			return err
		}
	}
	return nil
}

func (s *UtilityAccountService) runInTx(ctx context.Context, work func(context.Context) error) error {
	if s.db != nil && database.TxFromCtx(ctx) == nil {
		return runInServiceOrFallbackTx(ctx, s.db, work)
	}
	return work(ctx)
}

func (s *UtilityAccountService) affectedContractIDs(ctx context.Context, tenantID, contractID string) []string {
	contractID = strings.TrimSpace(contractID)
	if contractID == "" {
		return nil
	}
	ids := []string{contractID}
	if s.rentalRepo == nil {
		return ids
	}
	r, err := s.rentalRepo.GetByContractID(ctx, tenantID, contractID)
	if err == nil && r != nil {
		activeID := strings.TrimSpace(r.ContractID)
		if activeID != "" && activeID != contractID {
			ids = append(ids, activeID)
		}
	}
	return ids
}

func (s *UtilityAccountService) syncAffectedContracts(ctx context.Context, tenantID, contractID, bundledItemKey string, applyProRata *bool) error {
	if s.bundledSync == nil {
		return nil
	}
	stateSyncer, hasStateSync := s.bundledSync.(bundledAccountStateSyncer)
	for _, targetID := range s.affectedContractIDs(ctx, tenantID, contractID) {
		var err error
		if hasStateSync && (bundledItemKey != "" || applyProRata != nil) {
			err = stateSyncer.SyncBundledAccountState(ctx, tenantID, targetID, bundledItemKey, applyProRata)
		} else {
			err = s.bundledSync.SyncPendingChargesForContract(ctx, tenantID, targetID)
		}
		if err != nil {
			return err
		}
	}
	return nil
}
