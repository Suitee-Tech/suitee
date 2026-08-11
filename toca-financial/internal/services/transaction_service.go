package services

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

type TransactionService struct {
	repo transaction.RepositoryInterface
	db   *database.PostgresDB
}

type transactionVersionedRepository interface {
	UpdateIfVersion(ctx context.Context, t *transaction.Transaction, expected time.Time) (bool, error)
}

func NewTransactionService(repo transaction.RepositoryInterface) *TransactionService {
	return &TransactionService{repo: repo}
}

// WithDB makes multi-row lifecycle operations such as reversal atomic.
func (s *TransactionService) WithDB(db *database.PostgresDB) *TransactionService {
	s.db = db
	return s
}

func (s *TransactionService) updateIfCurrent(ctx context.Context, t *transaction.Transaction, expected time.Time) error {
	versioned, ok := s.repo.(transactionVersionedRepository)
	if !ok {
		return s.repo.Update(ctx, t)
	}
	updated, err := versioned.UpdateIfVersion(ctx, t, expected)
	if err != nil {
		return err
	}
	if !updated {
		return transaction.ErrConcurrentModification
	}
	return nil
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
	ContractID    string  `json:"contract_id"`
	Type          string  `json:"type"`
	Description   string  `json:"description"`
	Value         float64 `json:"value"`
	DateStr       string  `json:"date"` // ISO-8601
	Category      string  `json:"category,omitempty"`
	PaymentMethod string  `json:"payment_method,omitempty"`
}

// BatchCreateOutput wraps the result of a batch insert.
type BatchCreateOutput struct {
	Transaction *transaction.Transaction `json:"transaction"`
	Index       int                      `json:"index"`
	Error       string                   `json:"error,omitempty"`
}

// BatchCreate writes an atomic manual posting. The operation key is mandatory
// and produces stable posting and source IDs per line. Every item is validated
// before the repository is called; a retry returns the rows already persisted
// under those source IDs rather than fresh request-side objects.
func (s *TransactionService) BatchCreate(ctx context.Context, tenantID string, operationKey string, items []BatchCreateInput) ([]BatchCreateOutput, error) {
	tenantID = strings.TrimSpace(tenantID)
	operationKey = strings.TrimSpace(operationKey)
	if operationKey == "" {
		return nil, transaction.ErrBatchOperationKeyRequired
	}
	if tenantID == "" {
		return nil, fmt.Errorf("%w: tenant_id is required", transaction.ErrBatchValidation)
	}
	if len(items) == 0 {
		return nil, fmt.Errorf("%w: batch must contain at least one item", transaction.ErrBatchValidation)
	}

	// Keep the pre-existing non-empty-key source derivation stable so retries of
	// batches posted before this hardening still hit the same unique index row.
	batchEventID := events.DeriveNotificationID(operationKey, "batch", tenantID)
	txs := make([]*transaction.Transaction, 0, len(items))
	outputs := make([]BatchCreateOutput, len(items))
	validationErrors := make([]string, 0)

	for i, item := range items {
		outputs[i].Index = i
		date, err := parseBatchTransactionDate(item.DateStr)
		if err != nil {
			outputs[i].Error = fmt.Sprintf("invalid date: %v", err)
			validationErrors = append(validationErrors, fmt.Sprintf("item %d: %s", i, outputs[i].Error))
			continue
		}
		tt := transaction.Type(strings.TrimSpace(item.Type))
		if !transaction.IsValidType(tt) {
			outputs[i].Error = fmt.Sprintf("invalid transaction type: %s", item.Type)
			validationErrors = append(validationErrors, fmt.Sprintf("item %d: %s", i, outputs[i].Error))
			continue
		}
		tx := transaction.New(item.ContractID, tt, item.Description, item.Value, date, tenantID)
		tx.Category = item.Category
		tx.PaymentMethod = item.PaymentMethod

		lineIndex := strconv.Itoa(i)
		tx.SourceEventID = events.DeriveNotificationID(batchEventID, "batch_line", lineIndex)
		tx.ID = events.DeriveNotificationID(tx.SourceEventID, "posting")
		if err := tx.Validate(); err != nil {
			outputs[i].Error = err.Error()
			validationErrors = append(validationErrors, fmt.Sprintf("item %d: %s", i, outputs[i].Error))
			continue
		}

		txs = append(txs, tx)
		outputs[i] = BatchCreateOutput{
			Transaction: tx,
			Index:       i,
		}
	}

	if len(validationErrors) > 0 {
		return outputs, fmt.Errorf("%w: %s", transaction.ErrBatchValidation, strings.Join(validationErrors, "; "))
	}

	if err := s.repo.CreateBatch(ctx, txs); err != nil {
		return nil, fmt.Errorf("batch create: %w", err)
	}

	// Always read the committed rows back. On a retry the INSERTs are no-ops on
	// the source_event_id index, so these are the canonical original entities.
	for i, tx := range txs {
		canonical, err := s.repo.GetBySourceEventID(ctx, tenantID, tx.SourceEventID)
		if err != nil {
			return nil, fmt.Errorf("batch canonical lookup for item %d: %w", i, err)
		}
		if canonical == nil {
			return nil, fmt.Errorf("batch canonical lookup for item %d returned no transaction", i)
		}
		outputs[i].Transaction = canonical
	}

	return outputs, nil
}

func parseBatchTransactionDate(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, fmt.Errorf("date is required")
	}
	for _, layout := range []string{"2006-01-02", time.RFC3339Nano, time.RFC3339} {
		if parsed, err := time.Parse(layout, raw); err == nil {
			return parsed, nil
		}
	}
	return time.Time{}, fmt.Errorf("expected YYYY-MM-DD or RFC3339")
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
	if err := transaction.ValidateStatusTransition(existing.Status, t.Status); err != nil {
		return err
	}
	// Optimistic locking: prevents lost-update when two concurrent
	// requests update the same transaction.
	if !t.UpdatedAt.IsZero() && !existing.UpdatedAt.Equal(t.UpdatedAt) {
		return fmt.Errorf("%w; please refresh and retry", transaction.ErrConcurrentModification)
	}
	prev := audit.Snapshot(existing)
	t.TenantID = existing.TenantID
	t.ContractID = existing.ContractID
	t.CreatedAt = existing.CreatedAt
	if err := s.updateIfCurrent(ctx, t, existing.UpdatedAt); err != nil {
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
	expectedUpdatedAt := t.UpdatedAt
	pd := time.Time{}
	if paymentDate != nil {
		pd = *paymentDate
	}
	if err := t.MarkPaid(pd, method); err != nil {
		return nil, err
	}
	if err := s.updateIfCurrent(ctx, t, expectedUpdatedAt); err != nil {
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

	// Event/batch rows are part of an immutable financial trail. Deleting one
	// would orphan its Charge/Commission/Payout counterpart and also makes a
	// deterministic retry collide with the soft-deleted primary key. Correct
	// them through reversal instead. Only unsourced manual drafts may be removed.
	if strings.TrimSpace(tx.SourceEventID) != "" {
		return fmt.Errorf("%w: source-linked transactions must be reversed, not deleted", transaction.ErrInvalidStatusTransition)
	}
	if status := transaction.CanonicalStatus(tx.Status); status == transaction.StatusPaid || status == transaction.StatusReversed {
		return fmt.Errorf("%w: settled transactions must be reversed, not deleted", transaction.ErrInvalidStatusTransition)
	}

	if err := s.repo.Delete(ctx, id, tenantID); err != nil {
		return err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "transaction.deleted",
		EntityType: "Transaction",
		EntityID:   id,
		Before:     audit.Snapshot(tx),
	})
	return nil
}

// Reverse creates one idempotent reversal transaction for a paid posting. A
// deterministic source_event_id collapses concurrent/retried reversal calls,
// while the original remains in the terminal REVERSED state.
func (s *TransactionService) Reverse(ctx context.Context, id, tenantID, reason string, operatorID string) (*transaction.Transaction, error) {
	if s.db != nil && database.TxFromCtx(ctx) == nil {
		var reversed *transaction.Transaction
		err := s.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
			var err error
			reversed, err = s.reverse(database.WithTx(ctx, tx), id, tenantID, reason, operatorID)
			return err
		})
		return reversed, err
	}
	return s.reverse(ctx, id, tenantID, reason, operatorID)
}

func (s *TransactionService) reverse(ctx context.Context, id, tenantID, reason string, operatorID string) (*transaction.Transaction, error) {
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
	if original.Type == transaction.TypeEstorno {
		return nil, fmt.Errorf("%w: cannot reverse an estorno transaction", transaction.ErrInvalidStatusTransition)
	}

	reversalSourceEventID := events.DeriveNotificationID("transaction.reversal", tenantID, original.ID)
	existingReversal, err := s.repo.GetBySourceEventID(ctx, tenantID, reversalSourceEventID)
	if err != nil {
		return nil, fmt.Errorf("lookup existing reversal: %w", err)
	}
	if existingReversal != nil {
		return existingReversal, nil
	}
	if transaction.CanonicalStatus(original.Status) != transaction.StatusPaid {
		return nil, fmt.Errorf("%w: only PAID transactions can be reversed (current: %s)", transaction.ErrInvalidStatusTransition, original.Status)
	}

	reversed, err := original.Reverse(reason, original.ID)
	if err != nil {
		return nil, err
	}
	reversed.SourceEventID = reversalSourceEventID

	before := audit.Snapshot(original)
	prevStatus := original.Status
	prevUpdatedAt := original.UpdatedAt
	expectedUpdatedAt := original.UpdatedAt
	if err := original.MarkReversed(); err != nil {
		return nil, err
	}
	if err := s.updateIfCurrent(ctx, original, expectedUpdatedAt); err != nil {
		if errors.Is(err, transaction.ErrConcurrentModification) {
			canonical, getErr := s.repo.GetBySourceEventID(ctx, tenantID, reversalSourceEventID)
			if getErr != nil {
				return nil, fmt.Errorf("lookup concurrent reversal: %w", getErr)
			}
			if canonical != nil {
				return canonical, nil
			}
		}
		return nil, fmt.Errorf("failed to mark original as reversed: %w", err)
	}

	if err := s.Create(ctx, reversed); err != nil {
		if errors.Is(err, transaction.ErrTransactionAlreadyExists) {
			canonical, getErr := s.repo.GetBySourceEventID(ctx, tenantID, reversalSourceEventID)
			if getErr != nil {
				return nil, fmt.Errorf("lookup canonical reversal: %w", getErr)
			}
			if canonical != nil {
				return canonical, nil
			}
		}
		// Lightweight fakes/legacy callers may not inject a DB. Preserve their
		// compensating update; production rolls both writes back atomically.
		if s.db == nil && database.TxFromCtx(ctx) == nil {
			original.Status = prevStatus
			original.UpdatedAt = prevUpdatedAt
			_ = s.repo.Update(ctx, original)
		}
		return nil, fmt.Errorf("failed to create reversal transaction: %w", err)
	}

	audit.Record(ctx, audit.Entry{
		Action:     "transaction.reversed",
		EntityType: "Transaction",
		EntityID:   original.ID,
		Before:     before,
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

	expectedUpdatedAt := t.UpdatedAt
	if err := t.MarkPaid(paymentDate, method); err != nil {
		return nil, fmt.Errorf("tx settle: %w", err)
	}
	if err := s.updateIfCurrent(ctx, t, expectedUpdatedAt); err != nil {
		return nil, fmt.Errorf("tx settle: update %s: %w", t.ID, err)
	}
	return t, nil
}
