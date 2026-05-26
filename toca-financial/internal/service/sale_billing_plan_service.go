package service

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
)

// SaleBillingPlanService is the SALE sibling of RentalChargeConfigService.
// While rental configs emit a recurring stream of monthly charges until
// the contract ends, a sale billing plan pre-generates the entire payment
// calendar at signing time — either one charge (SINGLE / à vista) or N
// installments (INSTALLMENTS). Each emitted charge carries a deterministic
// SourceEventID ("sale.<plan_id>.installment.<i>") so broker re-deliveries
// collapse on the partial unique index from migration 20260518120000.
type SaleBillingPlanService struct {
	repo          sale_billing_plan.Repository
	chargeService *ChargeService
	gateway       AbacatePayGateway
}

func NewSaleBillingPlanService(repo sale_billing_plan.Repository, chargeService *ChargeService, gateway AbacatePayGateway) *SaleBillingPlanService {
	return &SaleBillingPlanService{repo: repo, chargeService: chargeService, gateway: gateway}
}

// CreateAndGenerateCharges is the one entry point used by the SALE branch
// of ContractSignedEventHandler. It is idempotent on (tenant, contract):
// a second call returns the existing plan + 0 created when any charge for
// the contract already exists, matching the semantics that the rental
// equivalent already has.
//
// Charge calendar (cash legs only — dação/troca don't emit charges):
//   - DownPayment > 0   → "Sinal / Entrada" charge on FirstDueDate.
//   - Installments      → N "Parcela i/N" charges at +RecurrenceInterval days.
//   - Saldo > 0         → single "Saldo" charge on SaldoDueDate.
//
// Composite is the optional bag with the non-cash legs (dação, troca)
// plus the deferred saldo. Pass a zero-value CompositeInput when none of
// those legs apply — the simple "downpayment + installments" path stays
// unchanged.
func (s *SaleBillingPlanService) CreateAndGenerateCharges(
	ctx context.Context,
	tenantID, contractID, dealID, buyerPartyID, ownerID, propertyID string,
	mode sale_billing_plan.Mode,
	totalCents, downPaymentCents, installmentAmountCents int64,
	installmentCount int,
	firstDueDate time.Time,
	recurrenceIntervalDays int,
	composite sale_billing_plan.CompositeInput,
) (*sale_billing_plan.SaleBillingPlan, int, error) {
	existing, err := s.repo.GetByContractID(ctx, tenantID, contractID)
	if err != nil {
		return nil, 0, err
	}
	if existing != nil {
		return existing, 0, nil
	}

	plan, err := sale_billing_plan.New(tenantID, contractID, dealID, buyerPartyID, ownerID, propertyID, mode, totalCents, downPaymentCents, installmentAmountCents, installmentCount, firstDueDate, recurrenceIntervalDays, composite)
	if err != nil {
		return nil, 0, err
	}
	if err := s.repo.Create(ctx, plan); err != nil {
		return nil, 0, err
	}

	if err := s.ensureSaleProduct(ctx, plan); err != nil {
		// Best-effort: a missing product just means each charge generates an
		// ephemeral one via issueChargeCheckout. Log and continue.
		logger.FromContext(ctx).Warn("sale product not ensured", "error", err, "plan_id", plan.ID)
	}

	charges := s.buildCharges(plan)
	created := 0
	for _, ch := range charges {
		if _, err := s.chargeService.CreateWithSourceEventID(ctx, ch.SourceEventID, ch.ContractID, dealID, buyerPartyID, ch.TenantPartyID, ch.OwnerID, ch.PropertyID, ch.TenantID, ch.Type, ch.Description, ch.ReferenceMonth, ch.Amount.Float(), ch.DueDate); err != nil {
			return nil, 0, fmt.Errorf("failed to create sale charge %s: %w", ch.SourceEventID, err)
		}
		created++
	}
	return plan, created, nil
}

func (s *SaleBillingPlanService) GetByContractID(ctx context.Context, tenantID, contractID string) (*sale_billing_plan.SaleBillingPlan, error) {
	return s.repo.GetByContractID(ctx, tenantID, contractID)
}

func (s *SaleBillingPlanService) GetByID(ctx context.Context, tenantID, id string) (*sale_billing_plan.SaleBillingPlan, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

// ensureSaleProduct registers one Abacate Pay product the installment
// checkouts can share. We pick the installment value as the product price
// because that's the most common amount across charges; SINGLE plans use
// totalCents - downPaymentCents (same value held in InstallmentAmountCents
// thanks to the domain normalization).
func (s *SaleBillingPlanService) ensureSaleProduct(ctx context.Context, plan *sale_billing_plan.SaleBillingPlan) error {
	if s.gateway == nil || plan.AbacateProductID != "" {
		return nil
	}
	priceCents := plan.InstallmentAmountCents
	if priceCents <= 0 {
		priceCents = plan.TotalAmountCents
	}
	p, err := s.gateway.CreateProduct(ctx, abacate.ProductInput{
		ExternalID: fmt.Sprintf("sale-plan-%s-r%d", plan.ID, plan.ProductRevision),
		Name:       fmt.Sprintf("Venda %s", plan.ContractID),
		PriceCents: priceCents,
		Currency:   "BRL",
	})
	if err != nil {
		return err
	}
	plan.AbacateProductID = p.ID
	return s.repo.Update(ctx, plan)
}

// buildCharges produces the in-memory list of charges to emit (cash legs
// only — non-cash legs like dação/troca are recorded on the plan but
// don't trigger an Abacate Pay charge). They are not persisted here; the
// caller hands each one off to ChargeService.CreateWithSourceEventID so
// the shared idempotency/audit path applies.
//
// Order: down payment (if any) → N installments → saldo (if any). Each
// charge gets a deterministic SourceEventID so broker re-deliveries
// collapse on the partial unique index.
func (s *SaleBillingPlanService) buildCharges(plan *sale_billing_plan.SaleBillingPlan) []*charge.Charge {
	estimated := plan.InstallmentCount + 2
	out := make([]*charge.Charge, 0, estimated)

	appendCashCharge := func(eventSuffix, description string, amountCents int64, due time.Time) {
		if amountCents <= 0 {
			return
		}
		ch, _ := charge.New(plan.ContractID, plan.BuyerPartyID, plan.OwnerID, plan.PropertyID, plan.TenantID,
			charge.TypeSale, description, monthKey(due),
			centsToFloat(amountCents), due)
		if ch == nil {
			return
		}
		ch.SourceEventID = fmt.Sprintf("sale.%s.%s", plan.ID, eventSuffix)
		ch.AbacateProductID = plan.AbacateProductID
		out = append(out, ch)
	}

	if plan.Mode == sale_billing_plan.ModeSingle {
		// SINGLE may still split into down payment + installment when
		// the operator wanted a single non-zero entrada plus a single
		// "parcela" representing the rest. Most often only one of the
		// two is non-zero; we emit only what's > 0 so the calendar
		// stays clean.
		appendCashCharge("downpayment", "Sinal / Entrada", plan.DownPaymentCents, plan.FirstDueDate)
		dueForInstallment := plan.FirstDueDate
		if plan.DownPaymentCents > 0 && plan.InstallmentAmountCents > 0 {
			dueForInstallment = dueForInstallment.AddDate(0, 0, plan.RecurrenceIntervalDays)
		}
		appendCashCharge("installment.1", "Pagamento à vista", plan.InstallmentAmountCents, dueForInstallment)
	} else {
		due := plan.FirstDueDate
		appendCashCharge("downpayment", "Sinal / Entrada", plan.DownPaymentCents, due)
		if plan.HasDownPayment() {
			due = due.AddDate(0, 0, plan.RecurrenceIntervalDays)
		}
		for i := 1; i <= plan.InstallmentCount; i++ {
			appendCashCharge(
				fmt.Sprintf("installment.%d", i),
				fmt.Sprintf("Parcela %d/%d", i, plan.InstallmentCount),
				plan.InstallmentAmountCents,
				due,
			)
			due = due.AddDate(0, 0, plan.RecurrenceIntervalDays)
		}
	}

	if plan.HasSaldo() && plan.SaldoDueDate != nil {
		desc := plan.SaldoDescription
		if desc == "" {
			desc = "Saldo"
		}
		appendCashCharge("saldo", desc, plan.SaldoAmountCents, *plan.SaldoDueDate)
	}
	return out
}
