package services

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/payout_order"
)

// PayoutOrderService is the thin CRUD+state-machine surface over the
// payout_order repository. The richer orchestration (compute splits from a
// paid charge) lives in PayoutOrchestrationService; this service only
// handles the operator-driven verbs (list, approve, group, mark-paid,
// cancel) and direct creation.
type PayoutOrderService struct {
	repo              payout_order.Repository
	commissionService *CommissionService
}

func NewPayoutOrderService(repo payout_order.Repository) *PayoutOrderService {
	return &PayoutOrderService{repo: repo}
}

func (s *PayoutOrderService) SetCommissionService(service *CommissionService) {
	s.commissionService = service
}

func (s *PayoutOrderService) Create(ctx context.Context, order *payout_order.PayoutOrder) error {
	return s.repo.Create(ctx, order)
}

func (s *PayoutOrderService) GetByID(ctx context.Context, tenantID, id string) (*payout_order.PayoutOrder, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *PayoutOrderService) List(ctx context.Context, tenantID string, filter payout_order.ListFilter) ([]*payout_order.PayoutOrder, int64, error) {
	return s.repo.List(ctx, tenantID, filter)
}

// Totals retorna totais agregados server-side para KPIs da inbox,
// independente da paginação (FIN-COM-13).
func (s *PayoutOrderService) Totals(ctx context.Context, tenantID string, filter payout_order.ListFilter) (*payout_order.PayoutOrderTotals, error) {
	return s.repo.Totals(ctx, tenantID, filter)
}

// Approve drives the PENDING_REVIEW → APPROVED transition. The actor is
// stamped into the audit history so the team can answer "who approved
// this" without consulting external logs.
func (s *PayoutOrderService) Approve(ctx context.Context, tenantID, id, actor string) (*payout_order.PayoutOrder, error) {
	order, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if order == nil {
		return nil, fmt.Errorf("payout_order not found")
	}
	if err := order.Approve(actor); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, order); err != nil {
		return nil, err
	}
	s.cascadeCommissionStatus(ctx, order, commission.StatusApproved, "")
	return order, nil
}

func (s *PayoutOrderService) ApproveIdempotent(ctx context.Context, tenantID, id, actor string) (*payout_order.PayoutOrder, error) {
	order, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if order == nil {
		return nil, fmt.Errorf("payout_order not found")
	}
	if order.Status == payout_order.StatusApproved || order.Status == payout_order.StatusPaid {
		s.cascadeCommissionStatus(ctx, order, commission.StatusApproved, "")
		return order, nil
	}
	if err := order.Approve(actor); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, order); err != nil {
		return nil, err
	}
	s.cascadeCommissionStatus(ctx, order, commission.StatusApproved, "")
	return order, nil
}

func (s *PayoutOrderService) markLinkedCommissionPaid(ctx context.Context, order *payout_order.PayoutOrder, in MarkPaidInput) {
	if s.commissionService == nil || order == nil || order.RecipientType != payout_order.RecipientBroker {
		return
	}
	dealID, _ := order.SourceRef["deal_id"].(string)
	if dealID == "" {
		return
	}
	commissions, err := s.commissionService.ListByDeal(ctx, order.TenantID, dealID)
	if err != nil {
		return
	}
	for _, commission := range commissions {
		if commission.PayoutOrderID != order.ID {
			continue
		}
		_, _ = s.commissionService.MarkPaidWithProof(ctx, order.TenantID, commission.ID, in.ProofURL, in.Note)
	}
}

// cascadeCommissionStatus mirrors PayoutOrder status transitions to linked
// Commission entities. This keeps the operator's inbox view consistent:
// approving/cancelling a PayoutOrder automatically approves/cancels the
// underlying Commission row. MarkPaid is handled separately via
// markLinkedCommissionPaid because it requires proof_url.
//
// FIN-COM-06: lifecycle Commission ↔ PayoutOrder unificado.
func (s *PayoutOrderService) cascadeCommissionStatus(ctx context.Context, order *payout_order.PayoutOrder, target commission.Status, reason string) {
	if s.commissionService == nil || order == nil || order.RecipientType != payout_order.RecipientBroker {
		return
	}
	dealID, _ := order.SourceRef["deal_id"].(string)
	if dealID == "" {
		return
	}
	commissions, err := s.commissionService.ListByDeal(ctx, order.TenantID, dealID)
	if err != nil {
		return
	}
	for _, comm := range commissions {
		if comm.PayoutOrderID != order.ID {
			continue
		}
		switch target {
		case commission.StatusApproved:
			_, _ = s.commissionService.Approve(ctx, order.TenantID, comm.ID)
		case commission.StatusCancelled:
			_, _ = s.commissionService.Cancel(ctx, order.TenantID, comm.ID, reason)
		}
	}
}

// MarkPaid records that the operator settled the payout off-platform.
// Requires a proof URL (the settlement happened outside our system, the
// proof is our audit trail).
type MarkPaidInput struct {
	Method        string
	ProofURL      string
	ProofFilename string
	Note          string
}

func (s *PayoutOrderService) MarkPaid(ctx context.Context, tenantID, id, actor string, in MarkPaidInput) (*payout_order.PayoutOrder, error) {
	order, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if order == nil {
		return nil, fmt.Errorf("payout_order not found")
	}
	if err := order.MarkPaid(actor, in.Method, in.ProofURL, in.ProofFilename, in.Note); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, order); err != nil {
		return nil, err
	}
	s.markLinkedCommissionPaid(ctx, order, in)
	return order, nil
}

func (s *PayoutOrderService) MarkPaidIdempotent(ctx context.Context, tenantID, id, actor string, in MarkPaidInput) (*payout_order.PayoutOrder, error) {
	order, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if order == nil {
		return nil, fmt.Errorf("payout_order not found")
	}
	if order.Status == payout_order.StatusPaid {
		s.markLinkedCommissionPaid(ctx, order, in)
		return order, nil
	}
	if err := order.MarkPaid(actor, in.Method, in.ProofURL, in.ProofFilename, in.Note); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, order); err != nil {
		return nil, err
	}
	s.markLinkedCommissionPaid(ctx, order, in)
	return order, nil
}

func (s *PayoutOrderService) Cancel(ctx context.Context, tenantID, id, actor, reason string) (*payout_order.PayoutOrder, error) {
	order, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if order == nil {
		return nil, fmt.Errorf("payout_order not found")
	}
	if err := order.Cancel(actor, reason); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, order); err != nil {
		return nil, err
	}
	s.cascadeCommissionStatus(ctx, order, commission.StatusCancelled, reason)
	return order, nil
}

func (s *PayoutOrderService) CancelIdempotent(ctx context.Context, tenantID, id, actor, reason string) (*payout_order.PayoutOrder, error) {
	order, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if order == nil {
		return nil, fmt.Errorf("payout_order not found")
	}
	if order.Status == payout_order.StatusCancelled || order.Status == payout_order.StatusFailed {
		return order, nil
	}
	if err := order.Cancel(actor, reason); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, order); err != nil {
		return nil, err
	}
	s.cascadeCommissionStatus(ctx, order, commission.StatusCancelled, reason)
	return order, nil
}

// Group attaches a fresh group_id to a list of orders. The group_id is
// generated server-side (uuid). Each order goes through AssignGroup which
// validates the status; orders not in PENDING_REVIEW or APPROVED are
// skipped silently — the operator sees the unchanged status in the response.
func (s *PayoutOrderService) Group(ctx context.Context, tenantID string, ids []string, actor string) (string, []*payout_order.PayoutOrder, error) {
	return s.GroupWithID(ctx, tenantID, ids, actor, uuid.New().String())
}

func (s *PayoutOrderService) GroupWithID(ctx context.Context, tenantID string, ids []string, actor string, groupID string) (string, []*payout_order.PayoutOrder, error) {
	if len(ids) == 0 {
		return "", nil, fmt.Errorf("at least one order id is required")
	}
	orders, err := s.repo.ListByIDs(ctx, tenantID, ids)
	if err != nil {
		return "", nil, err
	}
	if groupID == "" {
		return "", nil, fmt.Errorf("group_id is required")
	}
	updated := make([]*payout_order.PayoutOrder, 0, len(orders))
	for _, o := range orders {
		if err := o.AssignGroup(groupID, actor); err != nil {
			// Skip orders not in an assignable status; the caller sees the
			// unchanged copy from a follow-up GET.
			continue
		}
		if err := s.repo.Update(ctx, o); err != nil {
			return "", updated, err
		}
		updated = append(updated, o)
	}
	if len(updated) == 0 {
		return "", nil, fmt.Errorf("no orders eligible for grouping")
	}
	return groupID, updated, nil
}
