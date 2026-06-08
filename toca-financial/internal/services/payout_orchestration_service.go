package services

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"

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
	if p.Value <= 0 || p.CommissionPct <= 0 {
		return nil
	}
	commissionCents := int64(math.Round(p.Value * 100 * p.CommissionPct / 100.0))
	if commissionCents <= 0 {
		return nil
	}
	label := fmt.Sprintf("Comissão (%.1f%%)", p.CommissionPct)
	order, err := payout_order.New(p.TenantID, payout_order.SourceManual, p.ContractID, payout_order.RecipientExternal, "", label, commissionCents, "system")
	if err != nil {
		return err
	}
	order.ContractID = p.ContractID
	order.SourceRef = map[string]any{
		"deal_id":     p.DealID,
		"charge_type": p.Type,
		"split_pct":   p.CommissionPct,
		"trigger":     "contract.signed",
	}
	order.SourceEventID = events.DeriveNotificationID("payout_order", p.TenantID, p.ContractID, string(payout_order.RecipientExternal), "", label)
	if err := s.repo.Create(ctx, order); err != nil && !errors.Is(err, payout_order.ErrPayoutOrderAlreadyExists) {
		return fmt.Errorf("payout order persist failed: %w", err)
	}

	// Provision one royalty_settlement payout per franchise royalty recorded
	// for this deal by the cross-company step (which runs before this in the
	// chain). Best-effort: a royalty failure does not abort the commission
	// payout above.
	s.provisionRoyaltiesAtSigning(ctx, in)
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

	// Leg 1: broker commissions. We don't have the per-broker breakdown
	// here (BrokerParticipations live in the contract.signed event
	// payload, not on ContractDTO), so we emit one consolidated line
	// addressed to RecipientExternal with the full commission_pct slice.
	// The operator splits it manually via the grouping UI, assigning
	// recipients per share. This keeps orchestration self-contained
	// without a new cross-service call.
	if s.dealClient != nil && c.ContractID != "" {
		contract, err := s.dealClient.GetContract(ctx, c.TenantID, c.ContractID)
		if err != nil {
			logger.FromContext(ctx).Warn("payout: contract lookup failed", "error", err, "contract_id", c.ContractID)
		} else if contract != nil && contract.CommissionPct > 0 {
			commissionCents := int64(math.Round(float64(paidCents) * contract.CommissionPct / 100.0))
			if commissionCents > 0 {
				out = append(out, splitLine{
					RecipientType:  payout_order.RecipientExternal,
					RecipientID:    "",
					RecipientLabel: fmt.Sprintf("Comissão (%.1f%%)", contract.CommissionPct),
					Percentage:     contract.CommissionPct,
					AmountCents:    commissionCents,
				})
			}
		}
	}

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
