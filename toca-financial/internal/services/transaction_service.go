package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

type TransactionService struct {
	repo transaction.RepositoryInterface
}

func NewTransactionService(repo transaction.RepositoryInterface) *TransactionService {
	return &TransactionService{repo: repo}
}

func (s *TransactionService) Create(ctx context.Context, t *transaction.Transaction) error {
	// Manual journal entries (entradas/saídas avulsas) may have no contract, as
	// long as they carry a description or category so the ledger stays
	// meaningful. Event-driven callers always pass a contract_id.
	if t.ContractID == "" && strings.TrimSpace(t.Description) == "" && strings.TrimSpace(t.Category) == "" {
		return fmt.Errorf("a manual transaction requires a description or category when contract_id is empty")
	}
	return s.repo.Create(ctx, t)
}

func (s *TransactionService) CreateWithSourceEventID(ctx context.Context, sourceEventID string, t *transaction.Transaction) error {
	if strings.TrimSpace(sourceEventID) != "" && t != nil {
		t.SourceEventID = sourceEventID
	}
	err := s.Create(ctx, t)
	if errors.Is(err, transaction.ErrTransactionAlreadyExists) {
		return nil
	}
	return err
}

func (s *TransactionService) CreateFromRequest(ctx context.Context, sourceEventID string, t *transaction.Transaction) (*transaction.Transaction, error) {
	sourceEventID = strings.TrimSpace(sourceEventID)
	if sourceEventID == "" {
		if err := s.Create(ctx, t); err != nil {
			return nil, err
		}
		return t, nil
	}
	if t != nil {
		t.SourceEventID = sourceEventID
	}
	err := s.Create(ctx, t)
	if errors.Is(err, transaction.ErrTransactionAlreadyExists) {
		tenantID := ""
		if t != nil {
			tenantID = t.TenantID
		}
		existing, gerr := s.repo.GetBySourceEventID(ctx, tenantID, sourceEventID)
		if gerr != nil {
			return nil, gerr
		}
		if existing != nil {
			return existing, nil
		}
		return t, nil
	}
	if err != nil {
		return nil, err
	}
	return t, nil
}

func (s *TransactionService) GetByID(ctx context.Context, id string) (*transaction.Transaction, error) {
	t, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("transaction not found")
	}
	return t, nil
}

func (s *TransactionService) Update(ctx context.Context, t *transaction.Transaction) error {
	existing, err := s.repo.GetByID(ctx, t.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("transaction not found")
	}
	t.TenantID = existing.TenantID
	t.ContractID = existing.ContractID
	t.CreatedAt = existing.CreatedAt
	return s.repo.Update(ctx, t)
}

// Settle records a manual baixa on a transaction: marks it Pago with the given
// payment date/method. Mirrors CommissionService.MarkPaidWithProof.
func (s *TransactionService) Settle(ctx context.Context, id, tenantID string, paymentDate *time.Time, method string) (*transaction.Transaction, error) {
	t, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("transaction not found")
	}
	if tenantID != "" && t.TenantID != tenantID {
		return nil, fmt.Errorf("transaction not found")
	}
	prev := t.Status
	pd := time.Time{}
	if paymentDate != nil {
		pd = *paymentDate
	}
	t.MarkPaid(pd, method)
	if err := s.repo.Update(ctx, t); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "settle",
		EntityType: "Transaction",
		EntityID:   t.ID,
		Before:     map[string]any{"status": prev},
		After:      map[string]any{"status": t.Status, "payment_date": t.PaymentDate},
	})
	return t, nil
}

func (s *TransactionService) Delete(ctx context.Context, id, tenantID string) error {
	return s.repo.Delete(ctx, id, tenantID)
}

func (s *TransactionService) List(ctx context.Context, tenantID, contractID string, limit, offset int64) ([]*transaction.Transaction, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, limit, offset)
}

func (s *TransactionService) Search(ctx context.Context, tenantID string, filter transaction.SearchFilter) ([]*transaction.Transaction, int64, error) {
	return s.repo.Search(ctx, tenantID, filter)
}
