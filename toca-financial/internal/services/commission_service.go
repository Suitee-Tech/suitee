package services

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
)

type CommissionRepository interface {
	Create(ctx context.Context, c *commission.Commission) error
	GetByID(ctx context.Context, tenantID, id string) (*commission.Commission, error)
	GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*commission.Commission, error)
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error)
	UpdateStatus(ctx context.Context, tenantID, id string, status commission.Status) error
	UpdateStatusByDealID(ctx context.Context, tenantID, dealID string, status commission.Status) error
	Update(ctx context.Context, c *commission.Commission) error
	ListByDealID(ctx context.Context, tenantID, dealID string) ([]*commission.Commission, error)
	ListByBrokerID(ctx context.Context, tenantID, brokerID string, limit, offset int64) ([]*commission.Commission, int64, error)
	Delete(ctx context.Context, id, tenantID string) error
}

type CommissionService struct {
	repo CommissionRepository
}

func NewCommissionService(repo CommissionRepository) *CommissionService {
	return &CommissionService{repo: repo}
}

// Create cria uma commission "crua" — usado pela rota manual
// POST /commissions. O fluxo automático (contract.signed) usa
// CreateWithRole abaixo, que carrega role/percentage/contractID.
func (s *CommissionService) Create(ctx context.Context, dealID, brokerID string, amount float64, tenantID string) (*commission.Commission, error) {
	c := commission.New(dealID, brokerID, amount, tenantID)
	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "create",
		EntityType: "Commission",
		EntityID:   c.ID,
		After: map[string]any{
			"deal_id":   dealID,
			"broker_id": brokerID,
			"amount":    amount,
		},
	})
	return c, nil
}

func (s *CommissionService) CreateFromRequest(ctx context.Context, sourceEventID, dealID, brokerID string, amount float64, tenantID string) (*commission.Commission, error) {
	c := commission.New(dealID, brokerID, amount, tenantID)
	c.SourceEventID = strings.TrimSpace(sourceEventID)
	if c.SourceEventID == "" {
		return s.Create(ctx, dealID, brokerID, amount, tenantID)
	}
	if err := s.repo.Create(ctx, c); err != nil {
		if errors.Is(err, commission.ErrCommissionAlreadyExists) {
			existing, gerr := s.repo.GetBySourceEventID(ctx, tenantID, c.SourceEventID)
			if gerr != nil {
				return nil, gerr
			}
			if existing != nil {
				return existing, nil
			}
		}
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "create",
		EntityType: "Commission",
		EntityID:   c.ID,
		After: map[string]any{
			"deal_id":        dealID,
			"broker_id":      brokerID,
			"amount":         amount,
			"source_event_id": c.SourceEventID,
		},
	})
	return c, nil
}

// CreateWithRole é o construtor preferido pelo event_handler — já carrega
// role, percentage e contract_id, e calcula NetAmount via RecomputeNet
// (sem deductions iniciais NetAmount == GrossAmount == amount).
func (s *CommissionService) CreateWithRole(ctx context.Context, dealID, brokerID, contractID, role string, percentage, amount float64, tenantID string) (*commission.Commission, error) {
	c := commission.NewWithRole(dealID, brokerID, contractID, role, percentage, amount, tenantID)
	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "create",
		EntityType: "Commission",
		EntityID:   c.ID,
		After: map[string]any{
			"deal_id":     dealID,
			"broker_id":   brokerID,
			"contract_id": contractID,
			"role":        role,
			"percentage":  percentage,
			"amount":      amount,
		},
	})
	return c, nil
}

func (s *CommissionService) CreateWithRoleFromEvent(ctx context.Context, sourceEventID, dealID, brokerID, contractID, role string, percentage, amount float64, tenantID, ownerID, customerID, propertyID string) (*commission.Commission, error) {
	c := commission.NewWithRole(dealID, brokerID, contractID, role, percentage, amount, tenantID)
	c.OwnerID = ownerID
	c.CustomerID = customerID
	c.PropertyID = propertyID
	c.SourceEventID = strings.TrimSpace(sourceEventID)
	if err := s.repo.Create(ctx, c); err != nil {
		if errors.Is(err, commission.ErrCommissionAlreadyExists) && c.SourceEventID != "" {
			existing, gerr := s.repo.GetBySourceEventID(ctx, tenantID, c.SourceEventID)
			if gerr != nil {
				return nil, gerr
			}
			if existing != nil {
				return existing, nil
			}
		}
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "create",
		EntityType: "Commission",
		EntityID:   c.ID,
		After: map[string]any{
			"deal_id":        dealID,
			"broker_id":      brokerID,
			"contract_id":    contractID,
			"role":           role,
			"percentage":     percentage,
			"amount":         amount,
			"owner_id":       ownerID,
			"customer_id":    customerID,
			"property_id":    propertyID,
			"source_event_id": c.SourceEventID,
		},
	})
	return c, nil
}

func (s *CommissionService) GetByID(ctx context.Context, tenantID, id string) (*commission.Commission, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *CommissionService) List(ctx context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset)
}

func (s *CommissionService) ListByDeal(ctx context.Context, tenantID, dealID string) ([]*commission.Commission, error) {
	return s.repo.ListByDealID(ctx, tenantID, dealID)
}

func (s *CommissionService) ListByBroker(ctx context.Context, tenantID, brokerID string, limit, offset int64) ([]*commission.Commission, int64, error) {
	return s.repo.ListByBrokerID(ctx, tenantID, brokerID, limit, offset)
}

// Approve transita PENDING → APPROVED via método de domínio. Usa Update
// porque o domain method ajusta UpdatedAt e o caller (UI) lê o objeto
// atualizado depois.
func (s *CommissionService) Approve(ctx context.Context, tenantID, id string) (*commission.Commission, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	prev := c.Status
	if err := c.Approve(); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "approve",
		EntityType: "Commission",
		EntityID:   c.ID,
		Before:     map[string]any{"status": prev},
		After:      map[string]any{"status": c.Status},
	})
	return c, nil
}

// MarkPaidWithProof aceita um proof_url (vindo do upload em /proofs) +
// nota opcional. Quando o caller é o webhook (sem proof), passa "" — o
// guard payout_proof_required fica na borda HTTP.
func (s *CommissionService) MarkPaidWithProof(ctx context.Context, tenantID, id, proofURL, note string) (*commission.Commission, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	prev := c.Status
	if err := c.MarkPaid(proofURL, note); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "mark_paid",
		EntityType: "Commission",
		EntityID:   c.ID,
		Before:     map[string]any{"status": prev},
		After: map[string]any{
			"status":    c.Status,
			"paid_at":   c.PaidAt,
			"proof_url": proofURL != "",
		},
	})
	return c, nil
}

// Pay é compat com handlers antigos que chamam Pay sem proof. Continua
// usando UpdateStatus para preservar a semântica simples (não calcula
// PaidAt). Novos fluxos devem chamar MarkPaidWithProof.
func (s *CommissionService) Pay(ctx context.Context, tenantID, id string) error {
	return s.repo.UpdateStatus(ctx, tenantID, id, commission.StatusPaid)
}

// PayByDealID é usado pelo invoice.paid handler para liquidar em lote
// todas as commissions de um deal. Mantido como UpdateStatusByDealID
// (não calcula PaidAt individualmente — é uma marcação coletiva).
func (s *CommissionService) PayByDealID(ctx context.Context, tenantID, dealID string) error {
	return s.repo.UpdateStatusByDealID(ctx, tenantID, dealID, commission.StatusPaid)
}

func (s *CommissionService) Cancel(ctx context.Context, tenantID, id, reason string) (*commission.Commission, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	prev := c.Status
	if err := c.Cancel(reason); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "cancel",
		EntityType: "Commission",
		EntityID:   c.ID,
		Before:     map[string]any{"status": prev},
		After:      map[string]any{"status": c.Status, "reason": reason},
	})
	return c, nil
}

// Reverse transita PAID/APPROVED → REVERSED para estorno contábil.
func (s *CommissionService) Reverse(ctx context.Context, tenantID, id, reason string) (*commission.Commission, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	prev := c.Status
	if err := c.Reverse(reason); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "reverse",
		EntityType: "Commission",
		EntityID:   c.ID,
		Before:     map[string]any{"status": prev},
		After:      map[string]any{"status": c.Status, "reason": reason},
	})
	return c, nil
}

// AddDeduction acrescenta uma dedução e recalcula NetAmount.
func (s *CommissionService) AddDeduction(ctx context.Context, tenantID, id string, d commission.Deduction) (*commission.Commission, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	prevNet := c.NetAmount
	if err := c.AddDeduction(d); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "add_deduction",
		EntityType: "Commission",
		EntityID:   c.ID,
		Before:     map[string]any{"net_amount": prevNet},
		After: map[string]any{
			"net_amount":  c.NetAmount,
			"kind":        d.Kind,
			"amount":      d.Amount,
			"description": d.Description,
		},
	})
	return c, nil
}

func (s *CommissionService) RemoveDeduction(ctx context.Context, tenantID, id string, idx int) (*commission.Commission, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	prevNet := c.NetAmount
	if err := c.RemoveDeduction(idx); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "remove_deduction",
		EntityType: "Commission",
		EntityID:   c.ID,
		Before:     map[string]any{"net_amount": prevNet},
		After:      map[string]any{"net_amount": c.NetAmount, "removed_index": idx},
	})
	return c, nil
}

// LinkPayoutOrder associa a commission a um payout_order. Chamado pelo
// PayoutOrchestrationService quando materializa orders a partir de
// commissions PAID. Idempotente.
func (s *CommissionService) LinkPayoutOrder(ctx context.Context, tenantID, id, payoutOrderID string) (*commission.Commission, error) {
	if strings.TrimSpace(payoutOrderID) == "" {
		return nil, errors.New("payout_order_id is required")
	}
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c.PayoutOrderID == payoutOrderID {
		return c, nil
	}
	c.PayoutOrderID = payoutOrderID
	c.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}
