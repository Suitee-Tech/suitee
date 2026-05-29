package services

import (
	"context"
	"fmt"
	"log"
	"math"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
)

// ChargeIssuanceHandler is the first step of the contract.signed
// pipeline. It emits the initial charges for the deal — either rental
// (config + consolidated aggregate) or sale (billing plan or legacy
// single charge).
//
// All optional dependencies match the historical contract: nil
// SaleBillingPlan falls back to the legacy "Parcela Inicial / Sinal"
// charge; nil RentalConfig disables rental charge generation; nil
// RentalService disables the consolidated Rental aggregate creation.
//
// The rental aggregate creation is best-effort: a failure is wrapped in
// BestEffortError so the chained handler can surface it via audit
// without aborting the pipeline (the underlying charges are still
// in place and reconciliation runs without the aggregate row).
type ChargeIssuanceHandler struct {
	chargeService          *ChargeService
	rentalConfigService    *RentalChargeConfigService
	rentalService          *RentalService
	saleBillingPlanService *SaleBillingPlanService
}

// NewChargeIssuanceHandler builds the first step of the chained
// contract.signed pipeline.
func NewChargeIssuanceHandler(
	chargeService *ChargeService,
	rentalConfigService *RentalChargeConfigService,
	rentalService *RentalService,
	saleBillingPlanService *SaleBillingPlanService,
) *ChargeIssuanceHandler {
	return &ChargeIssuanceHandler{
		chargeService:          chargeService,
		rentalConfigService:    rentalConfigService,
		rentalService:          rentalService,
		saleBillingPlanService: saleBillingPlanService,
	}
}

// Handle dispatches charges for the deal. Returns nil when the rental
// aggregate fails (wrapped BestEffortError) so the chained handler can
// continue with the transfer + commission steps.
func (h *ChargeIssuanceHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	p := in.Payload
	if isRentalDealType(p.Type) {
		if err := h.issueRentalCharges(ctx, in); err != nil {
			return err
		}
		if err := h.createRentalAggregate(ctx, in); err != nil {
			return err
		}
		return nil
	}
	return h.issueSaleCharges(ctx, in)
}

func (h *ChargeIssuanceHandler) issueRentalCharges(ctx context.Context, in ContractFinancialsInput) error {
	if h.rentalConfigService == nil {
		return nil
	}
	p := in.Payload
	defaultDueDay := 7
	firstChargeType := rental_charge_config.SameMonthProRata
	firstChargeDate := defaultFirstChargeDate(in.StartDate, defaultDueDay)
	monthlyCents := int64(math.Round(p.Value * 100))
	if _, _, err := h.rentalConfigService.CreateAndGenerateCharges(
		ctx, p.ContractID, p.TenantID, p.CustomerID, p.OwnerID, p.PropertyID,
		in.StartDate, in.EndDate, firstChargeDate, firstChargeType,
		defaultDueDay, monthlyCents,
	); err != nil {
		return fmt.Errorf("failed to generate rental charges: %v", err)
	}
	return nil
}

// createRentalAggregate persists the consolidated Rental row so admin
// UX and portal can navigate without traversing contract→deal manually.
// Best-effort: the underlying charges are already in place, and the
// aggregate can be backfilled via a CLI tool if needed.
func (h *ChargeIssuanceHandler) createRentalAggregate(ctx context.Context, in ContractFinancialsInput) error {
	if h.rentalService == nil {
		return nil
	}
	p := in.Payload
	if p.CustomerID == "" || p.OwnerID == "" {
		return nil
	}
	brokerID := ""
	if len(p.BrokerParticipations) > 0 {
		brokerID = p.BrokerParticipations[0].BrokerID
	}
	monthlyCents := int64(math.Round(p.Value * 100))
	if _, err := h.rentalService.CreateFromDeal(ctx, CreateFromDealInput{
		TenantID:          p.TenantID,
		DealID:            p.DealID,
		ContractID:        p.ContractID,
		PropertyID:        p.PropertyID,
		TenantLeadID:      p.CustomerID,
		OwnerLeadID:       p.OwnerID,
		BrokerID:          brokerID,
		StartDate:         in.StartDate,
		EndDate:           in.EndDate,
		MonthlyValueCents: monthlyCents,
	}); err != nil {
		return &BestEffortError{Phase: "rental_aggregate", Err: err}
	}
	return nil
}

func (h *ChargeIssuanceHandler) issueSaleCharges(ctx context.Context, in ContractFinancialsInput) error {
	p := in.Payload
	// When the SaleBillingPlanService is wired (default in production) we
	// pre-generate the entire payment calendar — either one charge
	// (SINGLE / à vista) or N installments. The plan is idempotent on
	// (tenant, contract); re-deliveries of contract.signed don't double-
	// bill thanks to the partial unique index on source_event_id from
	// migration 20260518120000.
	if h.saleBillingPlanService != nil && isSaleDealType(p.Type) {
		// FASE C — operador grava forma de pagamento na esteira via
		// UpsertDraft antes da assinatura. Se houver draft ativo,
		// materializamos a partir dele; caso contrário cai no fallback
		// SINGLE (à vista) com warning visual no log para o frontend
		// exibir "Sem plano configurado, gerada cobrança à vista".
		plan, _, draftErr := h.saleBillingPlanService.CreateFromDraft(
			ctx, p.TenantID, p.ContractID, p.DealID, p.CustomerID, p.OwnerID, p.PropertyID,
		)
		if draftErr != nil {
			return fmt.Errorf("failed to materialize SALE plan from draft: %v", draftErr)
		}
		if plan != nil {
			return nil
		}
		log.Printf("[WARN] SALE contract %s sem billing plan draft — caindo no fallback SINGLE à vista. Operador pode editar via Finance modal antes da primeira cobrança.", p.ContractID)
		totalCents := int64(math.Round(p.Value * 100))
		dueDate := time.Now().Add(5 * 24 * time.Hour)
		if _, _, err := h.saleBillingPlanService.CreateAndGenerateCharges(
			ctx, p.TenantID, p.ContractID, p.DealID, p.CustomerID, p.OwnerID, p.PropertyID,
			sale_billing_plan.ModeSingle, totalCents, 0, totalCents, 1, dueDate, 30,
			sale_billing_plan.CompositeInput{},
		); err != nil {
			return fmt.Errorf("failed to generate sale charges: %v", err)
		}
		return nil
	}

	// Legacy fallback: single charge, no SaleBillingPlan wired. Preserves
	// historical behaviour for handlers built before the feature.
	dueDate := time.Now().Add(5 * 24 * time.Hour)
	chargeType := charge.TypeRent
	desc := "Aluguel + Encargos"
	if isSaleDealType(p.Type) {
		chargeType = charge.TypeSale
		desc = "Parcela Inicial / Sinal"
	}
	refMonth := time.Now().Format("2006-01")
	sourceEventSeed := in.EventID
	if sourceEventSeed == "" {
		sourceEventSeed = events.DeriveNotificationID(p.TenantID, p.ContractID, "contract.signed")
	}
	sourceEventID := events.DeriveNotificationID(sourceEventSeed, "charge_issuance_legacy", p.ContractID, string(chargeType), refMonth)
	if _, err := h.chargeService.CreateWithSourceEventID(
		ctx, sourceEventID,
		p.ContractID, p.DealID, p.CustomerID,
		p.CustomerID, p.OwnerID, p.PropertyID, p.TenantID,
		chargeType, desc, refMonth, p.Value, dueDate,
	); err != nil {
		return fmt.Errorf("failed to create charge: %v", err)
	}
	return nil
}
