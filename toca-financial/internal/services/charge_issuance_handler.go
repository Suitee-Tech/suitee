package services

import (
	"context"
	"fmt"
	"math"

	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

// ChargeIssuanceHandler is the first step of the contract.signed
// pipeline. No modelo manual de provisionamento (sem emissão de
// cobrança e sem gateway) ele NÃO gera Charges: persiste apenas a base
// de controle — o rental_charge_config / sale_billing_plan (cronograma
// do que será devido) e o agregado Rental para navegação. A geração de
// Charges segue disponível (GenerateChargesByID / CreateAndGenerateCharges)
// caso a cobrança seja reativada no futuro.
//
// chargeService é preservado no struct para compatibilidade de wiring
// (NewChargeIssuanceHandler) mas não é mais usado aqui.
type ChargeIssuanceHandler struct {
	chargeService          *ChargeService
	rentalConfigService    *RentalChargeConfigService
	rentalService          *RentalService
	saleBillingPlanService *SaleBillingPlanService
	tenantSettings         *TenantFinancialSettingsService
}

func (h *ChargeIssuanceHandler) WithTenantSettings(settings *TenantFinancialSettingsService) *ChargeIssuanceHandler {
	h.tenantSettings = settings
	return h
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

// Handle persiste a base de controle do deal sem emitir cobranças: para
// RENT, o rental_charge_config + o agregado Rental; para SALE, o
// SaleBillingPlan a partir do draft. Os provisionamentos (comissão,
// repasse, payout) nascem nos passos seguintes da chain.
func (h *ChargeIssuanceHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	p := in.Payload
	if isRentalDealType(p.Type) {
		if err := h.provisionRentalConfig(ctx, in); err != nil {
			return err
		}
		if err := h.createRentalAggregate(ctx, in); err != nil {
			return err
		}
		return nil
	}
	return h.provisionSalePlan(ctx, in)
}

// provisionRentalConfig persiste o rental_charge_config (cronograma do
// aluguel) SEM gerar charges. É a base de controle do que será devido
// mensalmente; o repasse provisionado nasce no OwnerTransferHandler.
func (h *ChargeIssuanceHandler) provisionRentalConfig(ctx context.Context, in ContractFinancialsInput) error {
	if h.rentalConfigService == nil {
		return nil
	}
	p := in.Payload
	defaultDueDay := 7
	if h.tenantSettings != nil {
		if settings, err := h.tenantSettings.Get(ctx, p.TenantID); err == nil && settings != nil && settings.DefaultDueDay > 0 {
			defaultDueDay = settings.DefaultDueDay
		}
	}
	firstChargeType := rental_charge_config.SameMonthProRata
	firstChargeDate := defaultFirstChargeDate(in.StartDate, defaultDueDay)
	monthlyCents := int64(math.Round(p.Value * 100))
	if _, err := h.rentalConfigService.CreateConfigOnly(
		ctx, p.ContractID, p.TenantID, p.CustomerID, p.OwnerID, p.PropertyID,
		in.StartDate, in.EndDate, firstChargeDate, firstChargeType,
		defaultDueDay, monthlyCents,
	); err != nil {
		return fmt.Errorf("failed to create rental charge config: %v", err)
	}
	return nil
}

// createRentalAggregate persiste a row Rental consolidada para que a UX
// admin e o portal naveguem sem percorrer contract→deal manualmente.
// Best-effort: a config já está em base, e o agregado pode ser
// backfilled via CLI se necessário.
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

// provisionSalePlan materializa o SaleBillingPlan a partir do draft do
// operador SEM gerar charges. Sem draft ativo, nada é criado (sem
// fallback de cobrança à vista no modelo manual) — a comissão/payout do
// SALE ainda são provisionados nos passos seguintes da chain.
func (h *ChargeIssuanceHandler) provisionSalePlan(ctx context.Context, in ContractFinancialsInput) error {
	if h.saleBillingPlanService == nil {
		return nil
	}
	p := in.Payload
	if !isSaleDealType(p.Type) {
		return nil
	}
	// FIN-COM-11: CreatePlanFromDraftOnly é idempotente via ON CONFLICT
	// (tenant_id, source_event_id) no repositório. Re-deliveries do broker
	// colapsam em DO NOTHING — sem duplicatas.
	if _, err := h.saleBillingPlanService.CreatePlanFromDraftOnly(
		ctx, p.TenantID, p.ContractID, p.DealID, p.CustomerID, p.OwnerID, p.PropertyID,
	); err != nil {
		return fmt.Errorf("failed to materialize SALE billing plan: %v", err)
	}
	return nil
}
