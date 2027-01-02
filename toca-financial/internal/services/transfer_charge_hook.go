package services

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

// TransferChargeHook implementa chargeTransferHook (definido em
// charge_service.go) e é chamado por ChargeService.MarkPaid sempre que
// uma charge transita para PAID. Cria 1 OwnerTransfer por charge,
// idempotente em (tenant, source_charge_id), reutilizando o
// TransferService.EnsureMonthlyForChargePaid. Isso mantém parcelas SALE
// distintas mesmo quando vencem no mesmo reference_month.
//
// Aplicado para charges RENT e SALE — operador paga, repasse mensal
// é gerado automaticamente, fechando o ciclo end-to-end sem precisar
// de webhook do gateway.
//
// AdminFeePct vem do tenant_financial_settings.AdminFeePct (default
// 10%). Sem tenantSettings wired, cai para 0 (sem desconto) — a UI
// mostra warning quando esse é o caso para que operador configure.
type TransferChargeHook struct {
	transferService *TransferService
	tenantSettings  *TenantFinancialSettingsService
	managedBills    *ManagedBillService
	rentalConfigs   rentalAdminFeeConfigLookup
}

func NewTransferChargeHook(ts *TransferService, settings *TenantFinancialSettingsService) *TransferChargeHook {
	return &TransferChargeHook{transferService: ts, tenantSettings: settings}
}

func (h *TransferChargeHook) WithManagedBillService(service *ManagedBillService) *TransferChargeHook {
	h.managedBills = service
	return h
}

// WithRentalConfigLookup lets frozen per-contract admin fees (including explicit
// 0%) override tenant defaults when deriving legacy owner transfers.
func (h *TransferChargeHook) WithRentalConfigLookup(lookup rentalAdminFeeConfigLookup) *TransferChargeHook {
	h.rentalConfigs = lookup
	return h
}

// EnsureMonthlyForChargePaid resolve adminFeePct via tenant settings,
// delegando a criação/idempotência para o TransferService. Erros são
// logados e retornados; no caminho produtivo, ChargeService.MarkPaid mantém
// charge, repasse e downstream dentro da mesma transação.
//
// Aceita RENT e SALE, mas somente depois de a charge estar integralmente
// PAID. Para SALE sem reference_month, o EnsureMonthlyForChargePaid rejeita.
func (h *TransferChargeHook) EnsureMonthlyForChargePaid(ctx context.Context, c *charge.Charge) error {
	if h.transferService == nil || c == nil {
		return nil
	}
	if c.Status != charge.StatusPaid || c.PaidAmount == nil || c.PaidAmount.Cents() != c.TotalAmount.Cents() {
		return nil
	}
	// Accept RENT and SALE — both generate monthly owner transfers.
	// Other types (MAINTENANCE, etc.) are silently skipped.
	if c.Type != charge.TypeRent && c.Type != charge.TypeSale {
		return nil
	}
	// A charge without an owner (e.g. a manual charge not linked to a property)
	// has no repasse to release. The payment itself still succeeds; the owner
	// obligation is simply skipped instead of failing the whole reconcile.
	if strings.TrimSpace(c.OwnerID) == "" {
		slog.Warn("transfer hook: skipping owner transfer for charge without owner", "charge_id", c.ID, "contract_id", c.ContractID)
		return nil
	}
	// A3: do not auto-dispatch 100% of a manual SALE charge to the owner when
	// no economic allocation / SaleBillingPlan is present (risk of bypassing
	// brokerage commission). Require explicit confirmation or billing plan.
	if c.Type == charge.TypeSale && !chargeHasAllocations(c) {
		slog.Info("transfer hook: skipping auto 100% owner transfer for unallocated manual SALE charge",
			"charge_id", c.ID, "contract_id", c.ContractID)
		audit.Record(ctx, audit.Entry{
			Action:     "transfer.skipped_unallocated_sale",
			EntityType: "Charge",
			EntityID:   c.ID,
			Metadata: map[string]any{
				"contract_id":  c.ContractID,
				"amount_cents": c.TotalAmount.Cents(),
			},
		})
		return nil
	}
	var adminFeePct float64
	resolvedFromContract := false
	if c.Type == charge.TypeRent && h.rentalConfigs != nil && strings.TrimSpace(c.ContractID) != "" {
		cfg, cfgErr := h.rentalConfigs.GetByContractID(ctx, c.TenantID, c.ContractID)
		if cfgErr != nil {
			return cfgErr
		}
		if cfg != nil && (cfg.AdminFeeConfigured || cfg.AdminFeePercent > 0) {
			adminFeePct = cfg.AdminFeePercent
			resolvedFromContract = true
		}
	}
	if !resolvedFromContract && h.tenantSettings != nil {
		ts, err := h.tenantSettings.Get(ctx, c.TenantID)
		if err != nil {
			return err
		}
		if ts != nil {
			adminFeePct = ts.AdminFeePct
		}
	}
	ownerTransfer, _, err := h.transferService.EnsureMonthlyForChargePaid(ctx, c, adminFeePct)
	if err != nil {
		slog.Warn("transfer hook: failed to ensure monthly transfer", "charge_id", c.ID, "contract_id", c.ContractID, "reference_month", c.ReferenceMonth, "error", err)
		return err
	}
	if h.managedBills != nil && ownerTransfer != nil {
		inputs, err := managedBillInputsForPaidCharge(c, ownerTransfer)
		if err != nil {
			return err
		}
		for _, input := range inputs {
			if _, err := h.managedBills.EnsureReserved(ctx, input); err != nil {
				return fmt.Errorf("ensure managed bill for charge item %s: %w", input.SourceChargeItemID, err)
			}
		}
	}
	return nil
}

func chargeHasAllocations(c *charge.Charge) bool {
	for _, p := range c.Payments {
		if len(p.Allocations) > 0 {
			return true
		}
	}
	return false
}

func managedBillInputsForPaidCharge(c *charge.Charge, ownerTransfer *transfer.OwnerTransfer) ([]managed_bill.NewReservedInput, error) {
	if c == nil || ownerTransfer == nil {
		return nil, fmt.Errorf("charge and owner transfer are required")
	}
	if c.TenantID != ownerTransfer.TenantID || c.ID != ownerTransfer.SourceChargeID || c.ContractID != ownerTransfer.ContractID ||
		c.PropertyID != ownerTransfer.PropertyID || c.OwnerID != ownerTransfer.OwnerID {
		return nil, ErrManagedBillIdentityMismatch
	}
	ownerPayableByItem := make(map[string]int64)
	thirdPartyGuaranteeByItem := make(map[string]bool)
	for _, payment := range c.Payments {
		for _, allocation := range payment.Allocations {
			if allocation.Purpose == charge.AllocationPurposeLateFeeInterest {
				continue
			}
			itemID := strings.TrimSpace(allocation.ChargeItemID)
			if allocation.AllocationType == charge.AllocationTypeOwnerPayable &&
				strings.TrimSpace(allocation.BeneficiaryPartyID) == strings.TrimSpace(c.OwnerID) {
				ownerPayableByItem[itemID] += allocation.AmountCents
			}
			if allocation.AllocationType == charge.AllocationTypeInsurerPayable ||
				allocation.AllocationType == charge.AllocationTypeDepositPayable {
				thirdPartyGuaranteeByItem[itemID] = true
			}
		}
	}
	inputs := make([]managed_bill.NewReservedInput, 0)
	for _, item := range c.LineItems {
		if item.SettlementMode != charge.SettlementModeDirectLiquidation && item.SettlementMode != charge.SettlementModeOffset {
			continue
		}
		// Managed bills consume the owner's reserved pocket. Tenant-owned or
		// third-party items are intentionally outside this owner subledger.
		if strings.TrimSpace(item.EconomicOwnerID) != strings.TrimSpace(c.OwnerID) {
			continue
		}
		itemID := strings.TrimSpace(item.ID)
		amountCents := ownerPayableByItem[itemID]
		if amountCents <= 0 {
			// Third-party guarantee liabilities (deposit_payable 2.1.08, insurer_payable 2.1.09)
			// live outside OwnerBalance and therefore do not materialize owner-funded managed bills.
			if thirdPartyGuaranteeByItem[itemID] ||
				(item.AllocationType != "" && item.AllocationType != charge.AllocationTypeOwnerPayable) {
				continue
			}
			return nil, fmt.Errorf("owner-managed charge item %s has no owner-payable allocation", item.ID)
		}
		component := strings.TrimSpace(item.SourceID)
		if component == "" {
			component = strings.TrimSpace(item.Description)
		}
		creditor := strings.TrimSpace(item.CreditorName)
		if creditor == "" {
			creditor = strings.TrimSpace(item.Description)
		}
		inputs = append(inputs, managed_bill.NewReservedInput{
			TenantID: c.TenantID, SourceTransferID: ownerTransfer.ID, SourceChargeID: c.ID,
			SourceChargeItemID: item.ID, ContractID: c.ContractID, PropertyID: c.PropertyID, OwnerID: c.OwnerID,
			SourceKey: events.DeriveNotificationID("managed_bill.reserve", c.TenantID, ownerTransfer.ID, c.ID, item.ID),
			Component: component, Creditor: creditor, Description: item.Description, AmountCents: amountCents,
			DueDate: c.DueDate, CompetenceMonth: c.ReferenceMonth, ReservedBy: "system:charge-paid",
		})
	}
	return inputs, nil
}

// FindTransferForCharge retrieves the owner transfer associated with a paid
// charge, falling back to legacy contract/month identity when source_charge_id
// is absent.
func (h *TransferChargeHook) FindTransferForCharge(ctx context.Context, c *charge.Charge) (*transfer.OwnerTransfer, error) {
	if h == nil || h.transferService == nil || h.transferService.repo == nil || c == nil {
		return nil, nil
	}
	if identityRepo, ok := h.transferService.repo.(transferChargeIdentityRepository); ok {
		if t, err := identityRepo.GetBySourceChargeID(ctx, c.TenantID, c.ID); err != nil {
			return nil, err
		} else if t != nil {
			return t, nil
		}
		if t, err := identityRepo.GetLegacyByContractMonth(ctx, c.TenantID, c.ContractID, c.ReferenceMonth); err != nil {
			return nil, err
		} else if t != nil {
			return t, nil
		}
		return nil, nil
	}
	return h.transferService.repo.GetByContractMonth(ctx, c.TenantID, c.ContractID, c.ReferenceMonth)
}

func (h *TransferChargeHook) ListManagedBillsForContract(ctx context.Context, tenantID, contractID string) ([]*managed_bill.ManagedBill, error) {
	if h == nil || h.managedBills == nil || strings.TrimSpace(contractID) == "" {
		return nil, nil
	}
	var all []*managed_bill.ManagedBill
	var offset int64
	const limit int64 = 200
	for {
		items, total, err := h.managedBills.List(ctx, tenantID, managed_bill.Filter{
			ContractID: contractID,
			Limit:      limit,
			Offset:     offset,
		})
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

func (h *TransferChargeHook) CancelManagedBill(ctx context.Context, tenantID, id, actor string, expectedVersion int64, reason string) (*ManagedBillMutationResult, error) {
	if h == nil || h.managedBills == nil {
		return nil, fmt.Errorf("managed bill service not configured")
	}
	return h.managedBills.Cancel(ctx, tenantID, id, actor, expectedVersion, reason)
}

func (h *TransferChargeHook) SynchronizePendingTransferReserve(ctx context.Context, tenantID, transferID, actor string, activeReservedCents int64, note string) (bool, error) {
	if h == nil || h.transferService == nil || h.transferService.repo == nil || strings.TrimSpace(transferID) == "" {
		return false, nil
	}
	item, err := h.transferService.repo.GetByID(ctx, tenantID, transferID)
	if err != nil || item == nil {
		return false, err
	}
	expectedVersion := item.UpdatedAt
	changed, err := item.SynchronizePendingReservedBasis(actor, time.Now().UTC(), activeReservedCents, note)
	if err != nil || !changed {
		return false, err
	}
	if err := updateTransferIfCurrent(ctx, h.transferService.repo, item, expectedVersion); err != nil {
		return false, err
	}
	return true, nil
}

// ValidateChargeReversal runs the fail-closed settlement checks for ManagedBills
// and the linked OwnerTransfer without mutating any state.
func (h *TransferChargeHook) ValidateChargeReversal(ctx context.Context, c *charge.Charge) error {
	_, _, err := h.inspectChargeSettlementForReversal(ctx, c)
	return err
}

func (h *TransferChargeHook) inspectChargeSettlementForReversal(ctx context.Context, c *charge.Charge) (*transfer.OwnerTransfer, []*managed_bill.ManagedBill, error) {
	if h == nil || c == nil {
		return nil, nil, nil
	}
	t, err := h.findExactTransferForCharge(ctx, c)
	if err != nil {
		return nil, nil, err
	}
	if t != nil && t.Status == transfer.StatusProcessed && !t.SettledWithoutBalance {
		return nil, nil, fmt.Errorf("%w: não é possível estornar cobrança cujo repasse ao proprietário (%s) já foi processado", charge.ErrInvalidState, t.ID)
	}

	billsByID := make(map[string]*managed_bill.ManagedBill)
	if h.managedBills != nil {
		if t != nil {
			byTransfer, err := h.listManagedBillsByTransfer(ctx, c.TenantID, t.ID)
			if err != nil {
				return nil, nil, err
			}
			for _, b := range byTransfer {
				if b != nil && (b.SourceChargeID == "" || b.SourceChargeID == c.ID) {
					billsByID[b.ID] = b
				}
			}
		}
		if strings.TrimSpace(c.ContractID) != "" {
			byContract, err := h.ListManagedBillsForContract(ctx, c.TenantID, c.ContractID)
			if err != nil {
				return nil, nil, err
			}
			for _, b := range byContract {
				if b != nil && b.SourceChargeID == c.ID {
					billsByID[b.ID] = b
				}
			}
		}
	}

	activeBills := make([]*managed_bill.ManagedBill, 0, len(billsByID))
	for _, b := range billsByID {
		if b.Status == managed_bill.StatusCancelled {
			continue
		}
		if b.Status == managed_bill.StatusPaid || b.Status == managed_bill.StatusReconciled {
			return nil, nil, fmt.Errorf("%w: não é possível estornar cobrança com conta administrada paga ou conciliada (%s)", charge.ErrInvalidState, b.Description)
		}
		activeBills = append(activeBills, b)
	}
	return t, activeBills, nil
}

// ReverseChargeSettlement validates fail-closed settlement invariants and cancels
// unpaid managed bills and owner transfers originated from a reversed charge.
func (h *TransferChargeHook) ReverseChargeSettlement(ctx context.Context, c *charge.Charge, actor, actorLabel, reason string) error {
	if h == nil || c == nil {
		return nil
	}
	t, activeBills, err := h.inspectChargeSettlementForReversal(ctx, c)
	if err != nil {
		return err
	}

	for _, b := range activeBills {
		if err := h.managedBills.CancelForChargeReversal(ctx, c.TenantID, b.ID, actor, reason); err != nil {
			return err
		}
	}
	if t != nil && t.Status != transfer.StatusCancelled && h.transferService != nil {
		if err := h.transferService.CancelForChargeReversal(ctx, c.TenantID, t.ID, actor, actorLabel, reason); err != nil {
			return err
		}
	}
	return nil
}

func (h *TransferChargeHook) findExactTransferForCharge(ctx context.Context, c *charge.Charge) (*transfer.OwnerTransfer, error) {
	if h == nil || h.transferService == nil || h.transferService.repo == nil || c == nil {
		return nil, nil
	}
	if identityRepo, ok := h.transferService.repo.(transferChargeIdentityRepository); ok {
		if t, err := identityRepo.GetBySourceChargeID(ctx, c.TenantID, c.ID); err != nil {
			return nil, err
		} else if t != nil {
			return t, nil
		}
	}
	// Fallback only when a legacy transfer lacks source_charge_id; never attach a
	// different charge's transfer (e.g. multiple SALE installments in one month).
	t, err := h.FindTransferForCharge(ctx, c)
	if err != nil || t == nil {
		return nil, err
	}
	if strings.TrimSpace(t.SourceChargeID) != "" && t.SourceChargeID != c.ID {
		return nil, nil
	}
	return t, nil
}

func (h *TransferChargeHook) listManagedBillsByTransfer(ctx context.Context, tenantID, transferID string) ([]*managed_bill.ManagedBill, error) {
	if h == nil || h.managedBills == nil || strings.TrimSpace(transferID) == "" {
		return nil, nil
	}
	var all []*managed_bill.ManagedBill
	var offset int64
	const limit int64 = 200
	for {
		items, total, err := h.managedBills.List(ctx, tenantID, managed_bill.Filter{
			SourceTransferID: transferID,
			Limit:            limit,
			Offset:           offset,
		})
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
