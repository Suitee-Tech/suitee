package services

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/payout_order"
)

// PayoutOrchestrationService is invoked when a charge transitions to PAID
// and is responsible for materializing the split into payout_orders. It is
// idempotent on (charge_id, recipient_id): re-running the orchestration
// for the same charge does not create duplicate orders. Recompute is
// supported via RecomputeForCharge which cancels existing PENDING_REVIEW
// orders for that charge and re-emits a fresh set.
type PayoutOrchestrationService struct {
	repo               payout_order.Repository
	chargeRepo         charge.RepositoryInterface
	dealClient         *clients.DealClient
	partnerRoyaltyRepo payoutOrchestrationRoyaltyLookup
	commissionService  *CommissionService
}

// payoutOrchestrationRoyaltyLookup is the narrow surface this service
// needs from the partner_royalty repository. Defining it locally keeps the
// orchestration testable against fakes without coupling to the full repo.
type payoutOrchestrationRoyaltyLookup interface {
	ListByDealID(ctx context.Context, dealID string) ([]map[string]any, error)
}

func NewPayoutOrchestrationService(repo payout_order.Repository, chargeRepo charge.RepositoryInterface, dealClient *clients.DealClient) *PayoutOrchestrationService {
	return &PayoutOrchestrationService{repo: repo, chargeRepo: chargeRepo, dealClient: dealClient}
}

func (s *PayoutOrchestrationService) SetRoyaltyLookup(l payoutOrchestrationRoyaltyLookup) {
	s.partnerRoyaltyRepo = l
}

func (s *PayoutOrchestrationService) SetCommissionService(service *CommissionService) {
	s.commissionService = service
}

// OnChargePaid is the main entry point. Wired from the InvoicePaidEvent
// handler (which fires when ChargeService.MarkPaid settles a charge).
// Best-effort: a partial failure logs and continues; the operator can
// recompute manually via RecomputeForCharge.
func (s *PayoutOrchestrationService) OnChargePaid(ctx context.Context, tenantID, chargeID string) error {
	if tenantID == "" || chargeID == "" {
		return nil
	}
	c, err := s.chargeRepo.GetByID(ctx, tenantID, chargeID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	if c == nil || c.Status != charge.StatusPaid {
		return nil
	}

	splits, err := s.computeSplits(ctx, c)
	if err != nil {
		return err
	}
	for _, sp := range splits {
		order, err := payout_order.New(tenantID, payout_order.SourceCharge, chargeID, sp.RecipientType, sp.RecipientID, sp.RecipientLabel, sp.AmountCents, "system")
		if err != nil {
			logger.FromContext(ctx).Warn("payout: skip invalid split", "error", err, "charge_id", chargeID, "recipient", sp.RecipientID)
			continue
		}
		order.ContractID = c.ContractID
		order.SourceRef = map[string]any{
			"deal_id":         c.DealID,
			"reference_month": c.ReferenceMonth,
			"charge_type":     string(c.Type),
			"amount_paid":     c.PaidAmount,
			"split_pct":       sp.Percentage,
		}
		order.SourceEventID = events.DeriveNotificationID("payout_order", tenantID, chargeID, string(sp.RecipientType), sp.RecipientID, sp.RecipientLabel)
		if err := s.repo.Create(ctx, order); err != nil {
			if errors.Is(err, payout_order.ErrPayoutOrderAlreadyExists) {
				continue
			}
			return fmt.Errorf("payout order persist failed: %w", err)
		}
	}
	return nil
}

// OnContractSigned materializa o payout_order de comissão no momento da
// assinatura do contrato, para o modelo manual de provisionamento (sem
// cobrança, sem gateway). Espelha a leg de comissão do OnChargePaid mas
// usa o valor do contrato (payload contract.signed) em vez de uma charge
// paga. Idempotente por SourceEventID. SourceType=manual com o contrato
// como origem — o operador tria como qualquer outro payout e liquida via
// /payout-orders/:id/approve + /mark-paid.
func (s *PayoutOrchestrationService) OnContractSigned(ctx context.Context, in ContractFinancialsInput) error {
	p := in.Payload
	if p == nil || p.TenantID == "" || p.ContractID == "" {
		return nil
	}

	// Use o plano canônico já resolvido pelo BrokerCommissionHandler.
	// O plano é frozen com PlanHash consistente com o preview. Só
	// re-resolve como fallback quando não foi populado (ex: legacy
	// path sem broker handler).
	plan := in.CommissionPlan
	if plan == nil || plan.IsZero() {
		resolved, err := ResolveCommissionPlan(CommissionPlanInput{
			DealType:             p.Type,
			DealValue:            p.Value,
			CommissionPct:        p.CommissionPct,
			BrokerParticipations: p.BrokerParticipations,
		})
		if err != nil {
			return fmt.Errorf("resolve payout commission plan: %w", err)
		}
		plan = &resolved
	}
	if p.Value <= 0 || plan.CommissionPct <= 0 {
		return nil
	}
	commissionCents := int64(math.Round(plan.TotalAmount * 100))
	if commissionCents <= 0 {
		return nil
	}
	if len(plan.Shares) > 0 {
		for _, share := range plan.Shares {
			if share.BrokerID == "" || share.Percentage <= 0 {
				continue
			}
			amount := int64(math.Round(share.Amount * 100))
			if amount <= 0 {
				continue
			}
			label := fmt.Sprintf("Comissão %s (%.1f%%)", share.Role, share.Percentage)
			linkRole := strings.ToLower(strings.TrimSpace(share.Role))
			sourceEventID := events.DeriveNotificationID(
				in.EventID, "commission_payout", p.ContractID,
				string(payout_order.RecipientBroker), share.BrokerID, linkRole,
			)
			if err := s.createSigningPayout(ctx, p.TenantID, p.ContractID, p.DealID, p.Type,
				payout_order.RecipientBroker, share.BrokerID, label, amount, share.Percentage,
				sourceEventID, linkRole); err != nil {
				return err
			}
		}
	}
	if settlement := in.CrossCompany; settlement != nil && settlement.RecipientTenant != "" && settlement.Amount > 0 {
		amount := int64(math.Round(settlement.Amount * 100))
		label := fmt.Sprintf("Comissão parceria (%.1f%%)", settlement.Percentage)
		sourceEventID := events.DeriveNotificationID(
			in.EventID, "commission_payout", p.ContractID,
			string(payout_order.RecipientPartnerTenant), settlement.RecipientTenant, "cross_company",
		)
		if err := s.createSigningPayout(ctx, p.TenantID, p.ContractID, p.DealID, p.Type,
			payout_order.RecipientPartnerTenant, settlement.RecipientTenant, label, amount, settlement.Percentage,
			sourceEventID, ""); err != nil {
			return err
		}
	}

	// Provision one royalty_settlement payout per franchise royalty recorded
	// for this deal by the cross-company step (which runs before this in the
	// chain). Best-effort: a royalty failure does not abort the commission
	// payout above.
	s.provisionRoyaltiesAtSigning(ctx, in)
	return nil
}

func (s *PayoutOrchestrationService) createSigningPayout(
	ctx context.Context,
	tenantID, contractID, dealID, dealType string,
	recipientType payout_order.RecipientType,
	recipientID, label string,
	amountCents int64,
	splitPct float64,
	sourceEventID, linkRole string,
) error {
	order, err := payout_order.New(tenantID, payout_order.SourceManual, contractID, recipientType, recipientID, label, amountCents, "system")
	if err != nil {
		return err
	}
	order.ContractID = contractID
	order.SourceRef = map[string]any{
		"deal_id": dealID, "charge_type": dealType, "split_pct": splitPct, "trigger": "contract.signed",
	}
	// The identity of this obligation comes from the immutable delivery and
	// beneficiary, never from label/percentage/amount. A retry after rules
	// change must resolve the original order instead of creating a new debt.
	order.SourceEventID = sourceEventID

	// Compatibility bridge: releases before FIN-COM-07 keyed signing payouts
	// with the mutable label. Reuse that row when present so a redrive across
	// the deployment boundary cannot create a second obligation.
	legacySourceEventID := events.DeriveNotificationID(
		"payout_order", tenantID, contractID, string(recipientType), recipientID, label,
	)
	persistedOrder, err := s.repo.GetBySourceEventID(ctx, tenantID, legacySourceEventID)
	if err != nil {
		return fmt.Errorf("legacy payout order lookup failed: %w", err)
	}
	if persistedOrder == nil {
		persistedOrder = order
		if err := s.repo.Create(ctx, order); err != nil {
			if !errors.Is(err, payout_order.ErrPayoutOrderAlreadyExists) {
				return fmt.Errorf("payout order persist failed: %w", err)
			}

			// Create generated a fresh UUID before the unique source_event_id
			// constraint detected this delivery as a retry. Resolve the aggregate
			// that actually won the first insert so Commission never links to the
			// discarded in-memory UUID.
			persistedOrder, err = s.repo.GetBySourceEventID(ctx, tenantID, order.SourceEventID)
			if err != nil {
				return fmt.Errorf("existing payout order lookup failed: %w", err)
			}
			if persistedOrder == nil || persistedOrder.ID == "" {
				return fmt.Errorf("existing payout order not found for source_event_id %s", order.SourceEventID)
			}
		}
	}
	if s.commissionService != nil && recipientType == payout_order.RecipientBroker && dealID != "" && recipientID != "" {
		commissions, err := s.commissionService.ListByDeal(ctx, tenantID, dealID)
		if err != nil {
			return fmt.Errorf("commission lookup for payout link failed: %w", err)
		}
		for _, commission := range commissions {
			commissionRole := strings.ToLower(strings.TrimSpace(commission.Role))
			if commission.ContractID == contractID && commission.BrokerID == recipientID && (linkRole == "" || commissionRole == linkRole) {
				if _, err := s.commissionService.LinkPayoutOrder(ctx, tenantID, commission.ID, persistedOrder.ID); err != nil {
					return fmt.Errorf("commission payout link failed: %w", err)
				}
				break
			}
		}
	}
	return nil
}

// provisionRoyaltiesAtSigning emits one royalty_settlement payout per
// partner_royalty recorded for the deal, using the one-time accrued amount
// (base * pct). Idempotent by SourceEventID. No-op when the royalty lookup is
// not wired or there are no royalties. Using the accrued amount (not a per-
// charge slice) keeps the royalty a single correct obligation, settleable via
// the payout rails and visible in the inbox's royalty bucket.
func (s *PayoutOrchestrationService) provisionRoyaltiesAtSigning(ctx context.Context, in ContractFinancialsInput) {
	p := in.Payload
	if s.partnerRoyaltyRepo == nil || p == nil || p.DealID == "" {
		return
	}
	royalties, err := s.partnerRoyaltyRepo.ListByDealID(ctx, p.DealID)
	if err != nil {
		logger.FromContext(ctx).Warn("payout: royalty lookup failed", "error", err, "deal_id", p.DealID)
		return
	}
	for _, r := range royalties {
		payee := asString(r["payee_tenant"])
		amount := asFloat(r["amount"])
		if payee == "" || amount <= 0 {
			continue
		}
		cents := int64(math.Round(amount * 100))
		if cents <= 0 {
			continue
		}
		label := fmt.Sprintf("Royalty %s", payee)
		order, err := payout_order.New(p.TenantID, payout_order.SourceRoyaltySettlement, asString(r["id"]), payout_order.RecipientRoyaltyPayee, payee, label, cents, "system")
		if err != nil {
			continue
		}
		order.ContractID = p.ContractID
		order.SourceRef = map[string]any{
			"deal_id":    p.DealID,
			"percentage": asFloat(r["percentage"]),
			"trigger":    "contract.signed",
		}
		order.SourceEventID = events.DeriveNotificationID("payout_order", p.TenantID, p.ContractID, string(payout_order.RecipientRoyaltyPayee), payee, label)
		if err := s.repo.Create(ctx, order); err != nil {
			if errors.Is(err, payout_order.ErrPayoutOrderAlreadyExists) {
				continue
			}
			logger.FromContext(ctx).Warn("payout: royalty order persist failed", "error", err, "deal_id", p.DealID, "payee", payee)
		}
	}
}

// RecomputeForCharge cancels every non-terminal payout currently linked to
// the charge and re-runs the orchestration. Used by the admin endpoint
// when a contract's commission percentages were corrected after the
// charge was already paid.
func (s *PayoutOrchestrationService) RecomputeForCharge(ctx context.Context, tenantID, chargeID, actor string) (int, error) {
	if tenantID == "" || chargeID == "" {
		return 0, nil
	}
	existing, _, err := s.repo.List(ctx, tenantID, payout_order.ListFilter{
		SourceType: string(payout_order.SourceCharge),
		SourceID:   chargeID,
		Limit:      200,
	})
	if err != nil {
		return 0, err
	}
	cancelled := 0
	for _, e := range existing {
		if e.Terminal() {
			continue
		}
		if err := e.Cancel(actor, "recompute"); err != nil {
			continue
		}
		if err := s.repo.Update(ctx, e); err != nil {
			return cancelled, err
		}
		cancelled++
	}
	if err := s.OnChargePaid(ctx, tenantID, chargeID); err != nil {
		return cancelled, err
	}
	return cancelled, nil
}

// splitLine is the in-memory representation of one computed split. Kept
// local so the public surface only exposes the verbs (OnChargePaid,
// RecomputeForCharge) and not the calculation internals.
type splitLine struct {
	RecipientType  payout_order.RecipientType
	RecipientID    string
	RecipientLabel string
	Percentage     float64
	AmountCents    int64
}

// computeSplits is where the business rules of "who gets paid when this
// charge clears" live. Today it covers:
//
//  1. Broker commissions: read from the contract's broker_participations
//     via the DealClient. Each broker gets contract.commission_pct *
//     participation_pct of the paid amount.
//  2. Partner royalties: any PENDING partner_royalty row tied to this
//     deal contributes one line to the royalty payee.
//
// Both legs are guarded by nil-checks so a partial wiring (e.g. royalty
// lookup not injected) still produces the broker commissions. The
// rounding residual is tracked so the operator can audit ", restante R$
// 0,02 não distribuído".
func (s *PayoutOrchestrationService) computeSplits(ctx context.Context, c *charge.Charge) ([]splitLine, error) {
	out := make([]splitLine, 0, 4)
	paidCents := c.TotalAmount.Cents()
	if c.PaidAmount != nil {
		paidCents = c.PaidAmount.Cents()
	}
	if paidCents <= 0 {
		return out, nil
	}

	// Comissões são provisionadas uma única vez em contract.signed.
	// Uma parcela paga não deve recriar a mesma obrigação.
	_ = ctx
	_ = paidCents

	// Royalties are intentionally NOT split per-charge here. A franchise
	// royalty is a one-time obligation provisioned at contract.signed by
	// provisionRoyaltiesAtSigning as a royalty_settlement payout with the
	// accrued amount (base * pct). Slicing pct of every paid charge would both
	// double-count and use the wrong base, so the charge path emits only the
	// broker commission line above.
	return out, nil
}

func asFloat(v any) float64 {
	switch t := v.(type) {
	case float64:
		return t
	case float32:
		return float64(t)
	case int:
		return float64(t)
	case int64:
		return float64(t)
	}
	return 0
}

func asString(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}
