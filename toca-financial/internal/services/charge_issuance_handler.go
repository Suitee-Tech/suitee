package services

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

// ChargeIssuanceHandler is the first step of the contract.signed pipeline.
// RENT persists its recurring configuration/aggregate; SALE materializes the
// operator-approved draft into a billing plan plus deterministic manual
// receivable Charges. No gateway charge is created.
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

// Handle persists the deal's billing basis: RENT config + aggregate, or the
// SALE plan and its manual receivable schedule. Commission, transfer and
// payout obligations are handled by the later steps.
func (h *ChargeIssuanceHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	p := in.Payload
	if isRentalDealType(p.Type) {
		if strings.TrimSpace(p.AmendsContractID) != "" {
			priorIDs, err := h.applyRentalAmendment(ctx, in)
			if err != nil {
				return err
			}
			return h.provisionAmendedRentalConfig(ctx, in, priorIDs)
		}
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

func (h *ChargeIssuanceHandler) resolveDefaultDueDay(ctx context.Context, tenantID string) (int, error) {
	defaultDueDay := 7
	if h.tenantSettings != nil {
		settings, err := h.tenantSettings.Get(ctx, tenantID)
		if err != nil {
			return 0, fmt.Errorf("load tenant financial settings: %w", err)
		}
		if settings != nil && settings.DefaultDueDay > 0 {
			defaultDueDay = settings.DefaultDueDay
		}
	}
	return defaultDueDay, nil
}

func (h *ChargeIssuanceHandler) applyRentalAmendment(ctx context.Context, in ContractFinancialsInput) ([]string, error) {
	p := in.Payload
	priorIDs := []string{strings.TrimSpace(p.AmendsContractID)}
	if h.rentalService == nil {
		return priorIDs, nil
	}
	brokerID := ""
	if len(p.BrokerParticipations) > 0 {
		brokerID = p.BrokerParticipations[0].BrokerID
	}
	monthlyCents := int64(math.Round(p.Value * 100))
	_, resolvedPriorIDs, err := h.rentalService.ApplyAmendment(ctx, ApplyAmendmentInput{
		TenantID:          p.TenantID,
		DealID:            p.DealID,
		ContractID:        p.ContractID,
		AmendsContractID:  p.AmendsContractID,
		PropertyID:        p.PropertyID,
		TenantLeadID:      p.CustomerID,
		OwnerLeadID:       p.OwnerID,
		BrokerID:          brokerID,
		StartDate:         in.StartDate,
		EndDate:           in.EndDate,
		MonthlyValueCents: monthlyCents,
		Guarantee:         guaranteeSummaryFromEventWithParties(p.Guarantee, p.Parties),
	})
	if err != nil {
		return resolvedPriorIDs, fmt.Errorf("failed to apply rental amendment: %w", err)
	}
	return resolvedPriorIDs, nil
}

func (h *ChargeIssuanceHandler) provisionAmendedRentalConfig(ctx context.Context, in ContractFinancialsInput, priorContractIDs []string) error {
	if h.rentalConfigService == nil {
		return nil
	}
	p := in.Payload
	defaultDueDay, err := h.resolveDefaultDueDay(ctx, p.TenantID)
	if err != nil {
		return err
	}
	cutoffDate := time.Now()
	if parsed, parseErr := time.Parse(time.RFC3339, strings.TrimSpace(p.SignedAt)); parseErr == nil {
		cutoffDate = parsed
	}
	effectiveStart := in.StartDate
	if cutoffDate.After(effectiveStart) {
		effectiveStart = cutoffDate
	}
	firstChargeType := rental_charge_config.SameMonthProRata
	firstChargeDate := defaultFirstChargeDate(effectiveStart, defaultDueDay)
	monthlyCents := int64(math.Round(p.Value * 100))

	_, created, err := h.rentalConfigService.CreateFromAmendmentAndGenerateCharges(
		withChargeDealID(ctx, p.DealID), p.ContractID, p.TenantID, p.CustomerID, p.OwnerID, p.PropertyID,
		priorContractIDs, in.StartDate, in.EndDate, firstChargeDate, firstChargeType,
		defaultDueDay, monthlyCents, cutoffDate,
	)
	if err != nil {
		return fmt.Errorf("failed to create amended rental charge config: %w", err)
	}
	if created > 0 {
		logger.FromContext(ctx).Info("cobranças emitidas na assinatura de aditivo",
			"contract_id", p.ContractID, "amends_contract_id", p.AmendsContractID, "created", created)
	}
	return nil
}

// provisionRentalConfig persiste o rental_charge_config (cronograma do
// aluguel) SEM gerar charges. É a base de controle do que será devido
// mensalmente; o repasse provisionado nasce no OwnerTransferHandler.
func (h *ChargeIssuanceHandler) provisionRentalConfig(ctx context.Context, in ContractFinancialsInput) error {
	if h.rentalConfigService == nil {
		return nil
	}
	p := in.Payload
	defaultDueDay, err := h.resolveDefaultDueDay(ctx, p.TenantID)
	if err != nil {
		return err
	}
	firstChargeType := rental_charge_config.SameMonthProRata
	firstChargeDate := defaultFirstChargeDate(in.StartDate, defaultDueDay)
	monthlyCents := int64(math.Round(p.Value * 100))

	// Emite as cobranças JUNTO com a config, e não como etapa manual separada.
	//
	// Antes o contrato assinado ficava com o cronograma provisionado e nenhuma
	// cobrança emitida — a emissão dependia do operador clicar "Emitir cobranças
	// previstas" na tela de Locação. Um contrato assinado sem nenhuma cobrança é
	// um contrato que não cobra, e nada na tela de contrato sinalizava isso.
	//
	// A emissão é idempotente: cada cobrança carrega um `source_event_id`
	// determinístico por competência, então uma reentrega do evento pula as
	// linhas já existentes em vez de duplicar. Isso também torna a mudança
	// segura para contratos antigos que ainda não têm cobranças.
	_, created, err := h.rentalConfigService.CreateAndGenerateCharges(
		withChargeDealID(ctx, p.DealID), p.ContractID, p.TenantID, p.CustomerID, p.OwnerID, p.PropertyID,
		in.StartDate, in.EndDate, firstChargeDate, firstChargeType,
		defaultDueDay, monthlyCents,
	)
	if err != nil {
		return fmt.Errorf("failed to create rental charge config: %w", err)
	}
	if created > 0 {
		logger.FromContext(ctx).Info("cobranças emitidas na assinatura",
			"contract_id", p.ContractID, "created", created)
	}
	return nil
}

// createRentalAggregate persiste a row Rental consolidada para que a UX
// admin e o portal naveguem sem percorrer contract→deal manualmente.
// Fail-fast: roda dentro da mesma transação do contrato assinado, então uma
// falha aqui reverte a config já escrita e mantém a entrega recuperável via
// redelivery do evento.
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
		Guarantee:         guaranteeSummaryFromEventWithParties(p.Guarantee, p.Parties),
	}); err != nil {
		return fmt.Errorf("failed to create rental aggregate: %w", err)
	}
	return nil
}

// provisionSalePlan materializes the operator's active draft and its manual
// receivable charges. No gateway is involved: rows start PENDING and are
// settled through the same idempotent payment flow as rent.
func (h *ChargeIssuanceHandler) provisionSalePlan(ctx context.Context, in ContractFinancialsInput) error {
	if h.saleBillingPlanService == nil {
		return nil
	}
	p := in.Payload
	if !isSaleDealType(p.Type) {
		return nil
	}
	// The frozen contract value must equal the draft total; stale drafts are
	// rejected before any monetary row is written.
	plan, _, err := h.saleBillingPlanService.CreateFromDraft(
		ctx, p.TenantID, p.ContractID, p.DealID, p.CustomerID, p.OwnerID, p.PropertyID,
		int64(math.Round(p.Value*100)),
	)
	if err != nil {
		return fmt.Errorf("failed to materialize SALE billing plan: %v", err)
	}
	if plan != nil && strings.TrimSpace(p.AmendsContractID) != "" {
		cancelled, cancelErr := h.saleBillingPlanService.CancelSupersededPendingCharges(
			ctx, p.TenantID, p.DealID, p.ContractID, p.AmendsContractID,
		)
		if cancelErr != nil {
			return fmt.Errorf("failed to cancel superseded SALE charges: %w", cancelErr)
		}
		if cancelled > 0 {
			logger.FromContext(ctx).Info("cobranças de venda substituídas canceladas no aditivo",
				"contract_id", p.ContractID, "amends_contract_id", p.AmendsContractID, "cancelled", cancelled)
		}
	}
	return nil
}

func guaranteeSummaryFromEvent(gp *contracts.ContractGuaranteePayload) *rental.GuaranteeSummary {
	return guaranteeSummaryFromEventWithParties(gp, nil)
}

func guaranteeSummaryFromEventWithParties(gp *contracts.ContractGuaranteePayload, parties []contracts.PartyPayload) *rental.GuaranteeSummary {
	if gp == nil || (gp.Type == "" && gp.SecurityDeposit <= 0) {
		return nil
	}
	heldCents := int64(0)
	if gp.SecurityDeposit > 0 {
		heldCents = int64(math.Round(gp.SecurityDeposit * 100))
	} else if gp.LegalCategory == "CAUCAO" && gp.Subtype == "DINHEIRO" && gp.TotalAmountCents > 0 {
		heldCents = gp.TotalAmountCents
	}
	guarantorLeadID := strings.TrimSpace(gp.GuarantorLeadID)
	if guarantorLeadID == "" {
		for _, party := range parties {
			role := strings.ToLower(strings.TrimSpace(party.Role))
			if (role == "fiador" || role == "guarantor") && strings.TrimSpace(party.LeadID) != "" {
				guarantorLeadID = strings.TrimSpace(party.LeadID)
				break
			}
		}
	}
	return &rental.GuaranteeSummary{
		ID:                       gp.ID,
		Type:                     gp.Type,
		LegalCategory:            gp.LegalCategory,
		Subtype:                  gp.Subtype,
		WorkflowStatus:           gp.WorkflowStatus,
		PayoutMode:               gp.PayoutMode,
		ProviderCode:             gp.ProviderCode,
		ProviderName:             gp.ProviderName,
		PolicyOrRef:              gp.PolicyOrRef,
		SecurityDepositHeldCents: heldCents,
		BillingChannel:           gp.BillingChannel,
		Installments:             gp.Installments,
		InstallmentCents:         gp.InstallmentCents,
		ValidFrom:                gp.ValidFrom,
		ValidUntil:               gp.ValidUntil,
		CommissionKind:           gp.CommissionKind,
		CommissionCents:          gp.CommissionCents,
		GuarantorLeadID:          guarantorLeadID,
	}
}
