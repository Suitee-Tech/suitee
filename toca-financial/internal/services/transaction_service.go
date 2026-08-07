package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// CommissionCleanupRepo is the subset of CommissionRepository needed for
// cascade-delete when a Transaction is removed.
type CommissionCleanupRepo interface {
	ListByDealID(ctx context.Context, tenantID, dealID string) ([]*commission.Commission, error)
	UpdateStatusByDealID(ctx context.Context, tenantID, dealID string, status commission.Status) error
	Delete(ctx context.Context, id, tenantID string) error
}

type TransactionService struct {
	repo     transaction.RepositoryInterface
	commRepo CommissionCleanupRepo // optional: cascade-delete on transaction removal
}

func NewTransactionService(repo transaction.RepositoryInterface) *TransactionService {
	return &TransactionService{repo: repo}
}

// WithCommissionCleanup enables cascade-delete: when a Transaction is
// deleted, associated Commission entities are soft-deleted as well.
func (s *TransactionService) WithCommissionCleanup(repo CommissionCleanupRepo) *TransactionService {
	s.commRepo = repo
	return s
}

func (s *TransactionService) Create(ctx context.Context, t *transaction.Transaction) error {
	// Manual journal entries (entradas/saídas avulsas) may have no contract, as
	// long as they carry a description or category so the ledger stays
	// meaningful. Event-driven callers always pass a contract_id.
	if t.ContractID == "" && strings.TrimSpace(t.Description) == "" && strings.TrimSpace(t.Category) == "" {
		return fmt.Errorf("a manual transaction requires a description or category when contract_id is empty")
	}
	if err := s.repo.Create(ctx, t); err != nil {
		return err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "transaction.created",
		EntityType: "Transaction",
		EntityID:   t.ID,
		After: map[string]any{
			"type":        t.Type,
			"value":       t.Value,
			"status":      t.Status,
			"description": t.Description,
			"contract_id": t.ContractID,
		},
		Metadata: map[string]any{
			"tenant_id":       t.TenantID,
			"source_event_id": t.SourceEventID,
		},
	})
	return nil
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

// BatchCreateInput is one line-item in a manual batch posting.
type BatchCreateInput struct {
	ContractID  string  `json:"contract_id"`
	Type        string  `json:"type"`
	Description string  `json:"description"`
	Value       float64 `json:"value"`
	DateStr     string  `json:"date"`     // ISO-8601
	Category    string  `json:"category,omitempty"`
	PaymentMethod string `json:"payment_method,omitempty"`
}

// BatchCreateOutput wraps the result of a batch insert.
type BatchCreateOutput struct {
	Transaction *transaction.Transaction `json:"transaction"`
	Index       int                      `json:"index"`
	Error       string                   `json:"error,omitempty"`
}

// BatchCreate escreve um lote de transações atômicas, gerando
// source_event_id único por linha para evitar colisão na unique
// constraint (FIN-E2E-22). Se falhar, nenhuma linha é persistida.
func (s *TransactionService) BatchCreate(ctx context.Context, tenantID string, batchEventID string, items []BatchCreateInput) ([]BatchCreateOutput, error) {
	if len(items) == 0 {
		return nil, fmt.Errorf("batch must contain at least one item")
	}
	txs := make([]*transaction.Transaction, 0, len(items))
	outputs := make([]BatchCreateOutput, len(items))

	for i, item := range items {
		date, err := time.Parse("2006-01-02", item.DateStr)
		if err != nil {
			outputs[i] = BatchCreateOutput{Index: i, Error: fmt.Sprintf("data inválida: %v", err)}
			continue
		}
		tt := transaction.Type(item.Type)
		if !transaction.IsValidType(tt) {
			tt = transaction.TypeReceita
		}
		tx := transaction.New(item.ContractID, tt, item.Description, item.Value, date, tenantID)
		tx.Category = item.Category
		if item.PaymentMethod != "" {
			tx.PaymentMethod = item.PaymentMethod
		}
		// source_event_id único por linha índice dentro do lote
		sourceEventID := events.DeriveNotificationID(batchEventID, "batch_line", fmt.Sprintf("%d", i))
		tx.SourceEventID = sourceEventID
		txs = append(txs, tx)
		outputs[i] = BatchCreateOutput{
			Transaction: tx,
			Index:       i,
		}
	}

	if len(txs) == 0 {
		return outputs, nil
	}

	if err := s.repo.CreateBatch(ctx, txs); err != nil {
		return nil, fmt.Errorf("batch create: %w", err)
	}

	return outputs, nil
}

func (s *TransactionService) GetByID(ctx context.Context, tenantID, id string) (*transaction.Transaction, error) {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("transaction not found")
	}
	return t, nil
}

// GetBySourceEventID exposes the repository lookup to orchestration code that
// must bridge deterministic identifiers across releases. A missing row is a
// normal nil result.
func (s *TransactionService) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*transaction.Transaction, error) {
	if strings.TrimSpace(sourceEventID) == "" {
		return nil, nil
	}
	return s.repo.GetBySourceEventID(ctx, tenantID, sourceEventID)
}

func (s *TransactionService) Update(ctx context.Context, t *transaction.Transaction) error {
	existing, err := s.repo.GetByID(ctx, t.TenantID, t.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("transaction not found")
	}
	// Optimistic locking: prevents lost-update when two concurrent
	// requests update the same transaction.
	if !t.UpdatedAt.IsZero() && !existing.UpdatedAt.Equal(t.UpdatedAt) {
		return fmt.Errorf("transaction was modified by another request; please refresh and retry")
	}
	prev := audit.Snapshot(existing)
	t.TenantID = existing.TenantID
	t.ContractID = existing.ContractID
	t.CreatedAt = existing.CreatedAt
	if err := s.repo.Update(ctx, t); err != nil {
		return err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "transaction.updated",
		EntityType: "Transaction",
		EntityID:   t.ID,
		Before:     prev,
		After:      audit.Snapshot(t),
	})
	return nil
}

// Settle records a manual baixa on a transaction: marks it Pago with the given
// payment date/method. Mirrors CommissionService.MarkPaidWithProof.
func (s *TransactionService) Settle(ctx context.Context, id, tenantID string, paymentDate *time.Time, method string) (*transaction.Transaction, error) {
	t, err := s.repo.GetByID(ctx, tenantID, id)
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
	tx, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if tx == nil {
		return fmt.Errorf("transaction not found")
	}

	// Soft-delete da transaction.
	if err := s.repo.Delete(ctx, id, tenantID); err != nil {
		return err
	}

	// Cascade-delete: soft-delete das commissions vinculadas ao mesmo
	// contract_id. Usa deal_id quando contract_id é derivado de um deal.
	if s.commRepo != nil && tx.ContractID != "" {
		if cerr := s.commRepo.UpdateStatusByDealID(ctx, tenantID, tx.ContractID, commission.StatusCancelled); cerr != nil {
			// Best-effort: a transaction foi deletada; falha no
			// cascade é logada mas não reverte o delete.
			fmt.Printf("[WARN] cascade-delete commissions failed for transaction %s (contract %s): %v\n", id, tx.ContractID, cerr)
		}
	}

	audit.Record(ctx, audit.Entry{
		Action:     "transaction.deleted",
		EntityType: "Transaction",
		EntityID:   id,
		Before:     audit.Snapshot(tx),
	})
	return nil
}

// Reverse cria uma transação de estorno (TypeEstorno) que anula o valor da
// transação original. A original transita para REVERSED e a de estorno é
// criada com valor negativo. Só transações PAID que não sejam estorno podem
// ser revertidas. As duas escritas (update da original + create da reversa)
// não são atômicas — se a criação do estorno falhar, a original permanece
// REVERSED e o operador precisa reexecutar.
func (s *TransactionService) Reverse(ctx context.Context, id, tenantID, reason string, operatorID string) (*transaction.Transaction, error) {
	original, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if original == nil {
		return nil, fmt.Errorf("transaction not found")
	}
	if original.TenantID != tenantID {
		return nil, fmt.Errorf("transaction not found")
	}
	if original.Status != transaction.StatusPaid && original.Status != transaction.StatusPago {
		return nil, fmt.Errorf("only PAID transactions can be reversed (current: %s)", original.Status)
	}
	if original.Type == transaction.TypeEstorno {
		return nil, fmt.Errorf("cannot reverse an estorno transaction")
	}

	reversed := original.Reverse(reason, original.ID)
	if reversed == nil {
		return nil, fmt.Errorf("failed to create reversal transaction")
	}

	// Marca a original como REVERSED.
	prevStatus := original.Status
	original.Status = transaction.StatusReversed
	original.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, original); err != nil {
		return nil, fmt.Errorf("failed to mark original as reversed: %w", err)
	}

	// Cria o estorno (valor negativo).
	if err := s.Create(ctx, reversed); err != nil {
		// Rollback: reverte status da original.
		original.Status = prevStatus
		_ = s.repo.Update(ctx, original)
		return nil, fmt.Errorf("failed to create reversal transaction: %w", err)
	}

	audit.Record(ctx, audit.Entry{
		Action:     "transaction.reversed",
		EntityType: "Transaction",
		EntityID:   original.ID,
		Before:     audit.Snapshot(original),
		After:      map[string]any{"status": transaction.StatusReversed, "reversed_by": reversed.ID},
		Metadata: map[string]any{
			"reason":      reason,
			"operator_id": operatorID,
			"tenant_id":   tenantID,
		},
	})

	return reversed, nil
}

func (s *TransactionService) List(ctx context.Context, tenantID, contractID string, limit, offset int64) ([]*transaction.Transaction, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, limit, offset)
}

func (s *TransactionService) Search(ctx context.Context, tenantID string, filter transaction.SearchFilter) ([]*transaction.Transaction, int64, error) {
	return s.repo.Search(ctx, tenantID, filter)
}

// SettleReceivableBySourceEventID settles the receivable ledger entry that was
// materialized from the same upstream event as a paid charge.
//
// A contract can own unrelated transactions (commission, expense, transfer or
// even another receivable installment), so contract_id alone is not a safe
// settlement key. Until Transaction has a dedicated charge_id, an exact
// source_event_id match is the only supported link. Charges without that link
// intentionally leave the ledger untouched instead of guessing by contract.
func (s *TransactionService) SettleReceivableBySourceEventID(ctx context.Context, tenantID, contractID, sourceEventID string, paymentDate time.Time, method string) (*transaction.Transaction, error) {
	sourceEventID = strings.TrimSpace(sourceEventID)
	if sourceEventID == "" {
		return nil, nil
	}

	t, err := s.repo.GetBySourceEventID(ctx, tenantID, sourceEventID)
	if err != nil {
		return nil, fmt.Errorf("tx settle: lookup by source event: %w", err)
	}
	if t == nil {
		return nil, nil
	}
	if t.TenantID != tenantID || t.ContractID != contractID {
		return nil, fmt.Errorf("tx settle: source event %q does not belong to charge contract", sourceEventID)
	}
	if t.Type != transaction.TypeReceita {
		return nil, nil
	}
	if t.Status != transaction.StatusPending && t.Status != transaction.StatusOverdue {
		return nil, nil
	}

	t.MarkPaid(paymentDate, method)
	if err := s.repo.Update(ctx, t); err != nil {
		return nil, fmt.Errorf("tx settle: update %s: %w", t.ID, err)
	}
	return t, nil
}
