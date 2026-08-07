package services

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
)

// CrossCompanyHandler records the owner-company's commission share and,
// for franchise partnerships, the franchisor royalty. Runs BEFORE the
// broker step in the contract.signed chain so it can reduce
// p.CommissionPct before BrokerCommissionHandler distributes the remaining
// share to individual brokers.
//
// Entire surface is best-effort: every failure is wrapped in
// BestEffortError so the chained handler routes it to audit without
// aborting (the single-company financials are already complete by this
// point).
type CrossCompanyHandler struct {
	crossRepo             CrossCompanyLookup
	txService             *TransactionService
	commissionService     *CommissionService
	partnerRoyaltyService *PartnerRoyaltyService
}

// NewCrossCompanyHandler builds the cross-company step. When crossRepo
// or partnerRoyaltyService is nil the handler is a no-op — matches the
// historical behaviour where the cross-company hook had to be wired
// explicitly via main.go.
func NewCrossCompanyHandler(
	crossRepo CrossCompanyLookup,
	txService *TransactionService,
	commissionService *CommissionService,
	partnerRoyaltyService *PartnerRoyaltyService,
) *CrossCompanyHandler {
	return &CrossCompanyHandler{
		crossRepo:             crossRepo,
		txService:             txService,
		commissionService:     commissionService,
		partnerRoyaltyService: partnerRoyaltyService,
	}
}

// Handle splits the commission per the partnership model and records
// the franchise royalty when applicable. Returns BestEffortError on any
// lookup/write failure.
func (h *CrossCompanyHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	if h.crossRepo == nil {
		return nil
	}
	p := in.Payload
	if p.PropertyID == "" {
		return nil
	}

	ownerTenant, err := h.crossRepo.PropertyOwnerTenant(ctx, p.PropertyID)
	if err != nil {
		log.Printf("[WARN] cross-company: failed to resolve owner tenant for property %s: %v", p.PropertyID, err)
		return &BestEffortError{Phase: "cross_company_owner_lookup", Err: err}
	}
	if ownerTenant == "" || ownerTenant == p.TenantID {
		return nil
	}

	pf, err := h.crossRepo.ActivePartnershipBetween(ctx, ownerTenant, p.TenantID)
	if err != nil {
		log.Printf("[WARN] cross-company: failed to look up partnership between %s and %s: %v", ownerTenant, p.TenantID, err)
		return &BestEffortError{Phase: "cross_company_partnership_lookup", Err: err}
	}
	if pf == nil {
		log.Printf("[INFO] cross-company deal %s (owner=%s, closer=%s) has no active partnership — no split applied", p.DealID, ownerTenant, p.TenantID)
		return nil
	}

	commissionAmount := p.Value * (p.CommissionPct / 100)
	ownerPct, closingPct := pf.EffectiveCommissionModel()
	if ownerPct < 0 || closingPct < 0 || ownerPct+closingPct < 99.99 || ownerPct+closingPct > 100.01 {
		return &BestEffortError{Phase: "cross_company_invalid_split", Err: fmt.Errorf("partnership commission split must sum to 100, got %.2f", ownerPct+closingPct)}
	}

	var firstErr error

	// ATENÇÃO: Escreve franchise royalty PRIMEIRO.
	// Se falhar, nada mais é escrito — estado limpo para retry.
	// Se sucesso mas owner share falhar, no retry o royalty é
	// idempotente (sourceEventID) e owner share é re-executado.
	if pf.IsFranchise() && h.partnerRoyaltyService != nil {
		if err := h.writeFranchiseRoyalty(ctx, in, pf, ownerTenant, commissionAmount); err != nil {
			firstErr = err
		}
	}

	ownerShare := commissionAmount * (ownerPct / 100)
	if in.CrossCompany != nil && ownerShare > 0 {
		in.CrossCompany.PartnershipID = pf.ID
		in.CrossCompany.RecipientTenant = ownerTenant
		in.CrossCompany.Amount = ownerShare
		in.CrossCompany.Percentage = ownerPct
	}
	if ownerShare > 0 {
		if err := h.writeOwnerShare(ctx, in.EventID, p.ContractID, p.DealID, ownerTenant, commissionAmount, ownerPct); err != nil && firstErr == nil {
			firstErr = err
		}
	}

	if firstErr != nil {
		return &BestEffortError{Phase: "cross_company", Err: firstErr}
	}
	// The broker step runs next and distributes only the closing company's
	// slice. The owner-company share above plus this reduced slice conserve
	// exactly 100% of the original commission base.
	p.CommissionPct = p.CommissionPct * (closingPct / 100)
	return nil
}

func (h *CrossCompanyHandler) writeOwnerShare(ctx context.Context, eventID, contractID, dealID, ownerTenant string, commissionAmount, ownerPct float64) error {
	if h.txService == nil {
		return nil
	}
	ownerShare := commissionAmount * (ownerPct / 100)
	if ownerShare <= 0 {
		return nil
	}
	desc := fmt.Sprintf("Comissão parceria (empresa captadora — %.1f%%)", ownerPct)
	tx := transaction.New(contractID, transaction.TypeComissao, desc, ownerShare, time.Now(), ownerTenant)
	tx.Category = "Comissão Parceria"
	sourceEventID := events.DeriveNotificationID(eventID, "cross_company_owner_share", contractID, dealID, ownerTenant)
	if err := h.txService.CreateWithSourceEventID(ctx, sourceEventID, tx); err != nil {
		log.Printf("[WARN] cross-company: failed to record owner-company commission share for deal %s tenant %s: %v", dealID, ownerTenant, err)
		return err
	}
	return nil
}

func (h *CrossCompanyHandler) writeFranchiseRoyalty(ctx context.Context, in ContractFinancialsInput, pf *repository.PartnershipFinancials, ownerTenant string, commissionAmount float64) error {
	p := in.Payload
	var totalDeductions float64
	if pf.EffectiveRoyaltyBase() == "net_commission" && h.commissionService != nil {
		if commissions, err := h.commissionService.ListByDeal(ctx, p.TenantID, p.DealID); err == nil {
			for _, c := range commissions {
				totalDeductions += c.SumDeductions()
			}
		} else {
			log.Printf("[WARN] cross-company: failed to load commissions for deal %s to compute net deductions: %v", p.DealID, err)
		}
	}
	base := royaltyBaseAmount(pf.EffectiveRoyaltyBase(), p.Value, commissionAmount, totalDeductions)
	if pf.RoyaltyPercentage <= 0 || base <= 0 {
		return nil
	}
	payerTenant := pf.TargetTenant
	payeeTenant := pf.RequesterTenant
	if payerTenant == "" || payeeTenant == "" || payerTenant == payeeTenant {
		return fmt.Errorf("invalid franchise direction for partnership %s", pf.ID)
	}
	sourceEventID := events.DeriveNotificationID(in.EventID, "partner_royalty", pf.ID, p.DealID, p.ContractID, payerTenant, payeeTenant)
	if _, err := h.partnerRoyaltyService.CreateFromEvent(ctx, sourceEventID, pf.ID, p.DealID, p.ContractID, payerTenant, payeeTenant, base, pf.RoyaltyPercentage); err != nil {
		log.Printf("[WARN] cross-company: failed to record franchise royalty for deal %s partnership %s: %v", p.DealID, pf.ID, err)
		return err
	}
	return nil
}
