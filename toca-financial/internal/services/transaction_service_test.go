package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// storingTxRepo is a minimal in-memory transaction.RepositoryInterface that
// actually persists Update, so settlement assertions are observable.
type storingTxRepo struct {
	byID        map[string]*transaction.Transaction
	batchCalls  int
	updateCalls int
}

func newStoringTxRepo() *storingTxRepo {
	return &storingTxRepo{byID: map[string]*transaction.Transaction{}}
}

func (r *storingTxRepo) Create(_ context.Context, t *transaction.Transaction) error {
	if t.SourceEventID != "" {
		for _, existing := range r.byID {
			if existing.TenantID == t.TenantID && existing.SourceEventID == t.SourceEventID {
				return transaction.ErrTransactionAlreadyExists
			}
		}
	}
	r.byID[t.ID] = t
	return nil
}

func (r *storingTxRepo) CreateBatch(_ context.Context, txs []*transaction.Transaction) error {
	r.batchCalls++
	for _, tx := range txs {
		duplicate := false
		for _, existing := range r.byID {
			if existing.TenantID == tx.TenantID && existing.SourceEventID == tx.SourceEventID {
				duplicate = true
				break
			}
		}
		if !duplicate {
			r.byID[tx.ID] = tx
		}
	}
	return nil
}

func (r *storingTxRepo) GetByID(_ context.Context, tenantID, id string) (*transaction.Transaction, error) {
	tx := r.byID[id]
	if tx == nil || tx.TenantID != tenantID {
		return nil, nil
	}
	return tx, nil
}

func (r *storingTxRepo) GetBySourceEventID(_ context.Context, tenantID, sourceEventID string) (*transaction.Transaction, error) {
	for _, t := range r.byID {
		if t.TenantID == tenantID && t.SourceEventID == sourceEventID {
			return t, nil
		}
	}
	return nil, nil
}

func (r *storingTxRepo) Update(_ context.Context, t *transaction.Transaction) error {
	r.updateCalls++
	r.byID[t.ID] = t
	return nil
}

func (r *storingTxRepo) Delete(_ context.Context, id, _ string) error {
	delete(r.byID, id)
	return nil
}

func (r *storingTxRepo) List(_ context.Context, _, _ string, _, _ int64) ([]*transaction.Transaction, int64, error) {
	return nil, 0, nil
}

func (r *storingTxRepo) Search(_ context.Context, _ string, _ transaction.SearchFilter) ([]*transaction.Transaction, int64, error) {
	return nil, 0, nil
}

func TestTransactionCreate_AllowsContractlessManualEntry(t *testing.T) {
	svc := NewTransactionService(newStoringTxRepo())
	entry := transaction.New("", transaction.TypeReceita, "Recebimento avulso", 500, time.Now(), "tenant-1")
	if err := svc.Create(context.Background(), entry); err != nil {
		t.Fatalf("expected contract-less entry with description to be allowed, got: %v", err)
	}
}

func TestTransactionCreate_RejectsEmptyContractlessEntry(t *testing.T) {
	svc := NewTransactionService(newStoringTxRepo())
	entry := transaction.New("", transaction.TypeDespesa, "", 0, time.Now(), "tenant-1")
	entry.Category = ""
	if err := svc.Create(context.Background(), entry); err == nil {
		t.Fatal("expected error for contract-less entry without description or category")
	}
}

func TestTransactionSettle_MarksPago(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
	_ = svc.Create(context.Background(), entry)

	pd := time.Date(2026, 6, 7, 0, 0, 0, 0, time.UTC)
	got, err := svc.Settle(context.Background(), entry.ID, "tenant-1", &pd, "PIX")
	if err != nil {
		t.Fatalf("settle failed: %v", err)
	}
	if got.Status != transaction.StatusPaid {
		t.Fatalf("expected status PAID, got %s", got.Status)
	}
	if got.PaymentDate == nil || !got.PaymentDate.Equal(pd) {
		t.Fatalf("expected payment date %v, got %v", pd, got.PaymentDate)
	}
	if got.PaymentMethod != "PIX" {
		t.Fatalf("expected method PIX, got %s", got.PaymentMethod)
	}
	// Persisted, not just mutated on the returned copy.
	if repo.byID[entry.ID].Status != transaction.StatusPaid {
		t.Fatal("expected settlement to persist via repo.Update")
	}
}

func TestTransactionSettle_TenantMismatchNotFound(t *testing.T) {
	svc := NewTransactionService(newStoringTxRepo())
	entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
	_ = svc.Create(context.Background(), entry)

	if _, err := svc.Settle(context.Background(), entry.ID, "tenant-2", nil, ""); err == nil {
		t.Fatal("expected not found for tenant mismatch")
	}
}

func TestSettleReceivableBySourceEventID_SettlesOnlyExactReceivable(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)

	receivable := transaction.New("contract-1", transaction.TypeReceita, "Parcela janeiro", 1000, time.Now(), "tenant-1")
	receivable.SourceEventID = "charge-source-1"
	otherReceivable := transaction.New("contract-1", transaction.TypeReceita, "Parcela fevereiro", 1000, time.Now(), "tenant-1")
	otherReceivable.SourceEventID = "charge-source-2"
	commission := transaction.New("contract-1", transaction.TypeComissao, "Comissão corretor", 60, time.Now(), "tenant-1")
	commission.SourceEventID = "commission-source-1"
	expense := transaction.New("contract-1", transaction.TypeDespesa, "Despesa do contrato", 25, time.Now(), "tenant-1")
	expense.SourceEventID = "expense-source-1"

	for _, tx := range []*transaction.Transaction{receivable, otherReceivable, commission, expense} {
		if err := repo.Create(context.Background(), tx); err != nil {
			t.Fatalf("create transaction: %v", err)
		}
	}

	paidAt := time.Date(2026, 8, 6, 12, 0, 0, 0, time.UTC)
	got, err := svc.SettleReceivableBySourceEventID(context.Background(), "tenant-1", "contract-1", "charge-source-1", paidAt, "PIX")
	if err != nil {
		t.Fatalf("settle linked receivable: %v", err)
	}
	if got == nil || got.ID != receivable.ID {
		t.Fatalf("expected linked receivable %s, got %#v", receivable.ID, got)
	}
	if receivable.Status != transaction.StatusPaid {
		t.Fatalf("expected linked receivable PAID, got %s", receivable.Status)
	}
	if receivable.PaymentDate == nil || !receivable.PaymentDate.Equal(paidAt) {
		t.Fatalf("expected payment date %v, got %v", paidAt, receivable.PaymentDate)
	}
	if receivable.PaymentMethod != "PIX" {
		t.Fatalf("expected PIX, got %q", receivable.PaymentMethod)
	}

	for name, tx := range map[string]*transaction.Transaction{
		"other receivable": otherReceivable,
		"commission":       commission,
		"expense":          expense,
	} {
		if tx.Status != transaction.StatusPending {
			t.Errorf("%s must remain PENDING, got %s", name, tx.Status)
		}
	}
}

func TestSettleReceivableBySourceEventID_DoesNotSettleNonReceivableOrGuessByContract(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	commission := transaction.New("contract-1", transaction.TypeComissao, "Comissão corretor", 60, time.Now(), "tenant-1")
	commission.SourceEventID = "shared-source"
	if err := repo.Create(context.Background(), commission); err != nil {
		t.Fatalf("create commission: %v", err)
	}

	got, err := svc.SettleReceivableBySourceEventID(context.Background(), "tenant-1", "contract-1", "shared-source", time.Now(), "PIX")
	if err != nil {
		t.Fatalf("non-receivable link should be a safe no-op: %v", err)
	}
	if got != nil {
		t.Fatalf("expected no settled transaction, got %#v", got)
	}
	if commission.Status != transaction.StatusPending {
		t.Fatalf("commission must remain PENDING, got %s", commission.Status)
	}

	got, err = svc.SettleReceivableBySourceEventID(context.Background(), "tenant-1", "contract-1", "", time.Now(), "PIX")
	if err != nil {
		t.Fatalf("missing link should be a safe no-op: %v", err)
	}
	if got != nil {
		t.Fatalf("expected no contract-wide fallback, got %#v", got)
	}
}

func TestTransactionBatchCreate_RequiresOperationKeyBeforeRepositoryCall(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)

	_, err := svc.BatchCreate(context.Background(), "tenant-1", "   ", []BatchCreateInput{{
		Type:        string(transaction.TypeReceita),
		Description: "Receita manual",
		Value:       100,
		DateStr:     "2026-08-10",
	}})
	if !errors.Is(err, transaction.ErrBatchOperationKeyRequired) {
		t.Fatalf("expected operation-key error, got %v", err)
	}
	if repo.batchCalls != 0 {
		t.Fatalf("repository must not be called, got %d calls", repo.batchCalls)
	}
}

func TestTransactionBatchCreate_ValidatesEveryLineBeforeAnyWrite(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)

	outputs, err := svc.BatchCreate(context.Background(), "tenant-1", "operation-1", []BatchCreateInput{
		{Type: string(transaction.TypeReceita), Description: "Data inválida", Value: 10, DateStr: "10/08/2026"},
		{Type: "not-a-type", Description: "Tipo inválido", Value: 20, DateStr: "2026-08-10"},
		{Type: string(transaction.TypeDespesa), Description: "Linha válida", Value: 30, DateStr: "2026-08-10"},
	})
	if !errors.Is(err, transaction.ErrBatchValidation) {
		t.Fatalf("expected batch validation error, got %v", err)
	}
	if len(outputs) != 3 {
		t.Fatalf("expected validation result for every line, got %d", len(outputs))
	}
	if outputs[0].Error == "" || outputs[1].Error == "" {
		t.Fatalf("expected both invalid lines to be reported: %#v", outputs)
	}
	if outputs[1].Transaction != nil {
		t.Fatal("invalid type must not be converted into a transaction")
	}
	if outputs[2].Error != "" {
		t.Fatalf("valid line should have no validation error, got %q", outputs[2].Error)
	}
	if repo.batchCalls != 0 || len(repo.byID) != 0 {
		t.Fatalf("invalid batch must perform no write: calls=%d rows=%d", repo.batchCalls, len(repo.byID))
	}
}

func TestTransactionBatchCreate_RetryReturnsCanonicalDeterministicRows(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	items := []BatchCreateInput{
		{Type: string(transaction.TypeReceita), Description: "Receita", Value: 100, DateStr: "2026-08-10"},
		{Type: string(transaction.TypeDespesa), Description: "Despesa", Value: 25, DateStr: "2026-08-11"},
	}

	first, err := svc.BatchCreate(context.Background(), "tenant-1", "operation-1", items)
	if err != nil {
		t.Fatalf("first batch: %v", err)
	}
	if first[0].Transaction.ID == first[1].Transaction.ID {
		t.Fatal("posting IDs must be unique per line")
	}
	if first[0].Transaction.SourceEventID == first[1].Transaction.SourceEventID {
		t.Fatal("source IDs must be unique per line")
	}
	if first[0].Transaction.ID == "" || first[0].Transaction.SourceEventID == "" {
		t.Fatal("posting and source IDs must be populated")
	}
	legacyBatchEventID := events.DeriveNotificationID("operation-1", "batch", "tenant-1")
	legacySourceID := events.DeriveNotificationID(legacyBatchEventID, "batch_line", "0")
	if first[0].Transaction.SourceEventID != legacySourceID {
		t.Fatalf("source derivation changed across releases: got %s want %s", first[0].Transaction.SourceEventID, legacySourceID)
	}

	canonical := repo.byID[first[0].Transaction.ID]
	canonical.Description = "canonical persisted value"
	second, err := svc.BatchCreate(context.Background(), "tenant-1", "operation-1", items)
	if err != nil {
		t.Fatalf("retry batch: %v", err)
	}
	if len(repo.byID) != 2 {
		t.Fatalf("retry must not create duplicate rows, got %d", len(repo.byID))
	}
	for i := range first {
		if first[i].Transaction.ID != second[i].Transaction.ID {
			t.Errorf("line %d posting ID changed on retry", i)
		}
		if first[i].Transaction.SourceEventID != second[i].Transaction.SourceEventID {
			t.Errorf("line %d source ID changed on retry", i)
		}
	}
	if second[0].Transaction != canonical || second[0].Transaction.Description != "canonical persisted value" {
		t.Fatalf("retry must return canonical persisted entity, got %#v", second[0].Transaction)
	}
}

func TestTransactionSettle_RejectsPaidAndReversedStates(t *testing.T) {
	for _, status := range []transaction.Status{transaction.StatusPaid, transaction.StatusReversed} {
		t.Run(string(status), func(t *testing.T) {
			repo := newStoringTxRepo()
			svc := NewTransactionService(repo)
			entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
			entry.Status = status
			if err := repo.Create(context.Background(), entry); err != nil {
				t.Fatalf("seed: %v", err)
			}

			_, err := svc.Settle(context.Background(), entry.ID, "tenant-1", nil, "PIX")
			if !errors.Is(err, transaction.ErrInvalidStatusTransition) {
				t.Fatalf("expected invalid transition for %s, got %v", status, err)
			}
			if entry.Status != status {
				t.Fatalf("status changed from %s to %s", status, entry.Status)
			}
			if repo.updateCalls != 0 {
				t.Fatalf("invalid transition must not be persisted, got %d updates", repo.updateCalls)
			}
		})
	}
}

func TestTransactionSettle_AllowsOverdueState(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
	entry.Status = transaction.StatusOverdue
	if err := repo.Create(context.Background(), entry); err != nil {
		t.Fatalf("seed: %v", err)
	}

	got, err := svc.Settle(context.Background(), entry.ID, "tenant-1", nil, "PIX")
	if err != nil {
		t.Fatalf("settle overdue transaction: %v", err)
	}
	if got.Status != transaction.StatusPaid {
		t.Fatalf("expected PAID, got %s", got.Status)
	}
}

func TestTransactionReverse_IsSingleAndReversedCannotBeSettled(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
	entry.Status = transaction.StatusPaid
	if err := repo.Create(context.Background(), entry); err != nil {
		t.Fatalf("seed: %v", err)
	}

	first, err := svc.Reverse(context.Background(), entry.ID, "tenant-1", "duplicidade", "operator-1")
	if err != nil {
		t.Fatalf("first reverse: %v", err)
	}
	second, err := svc.Reverse(context.Background(), entry.ID, "tenant-1", "retry", "operator-1")
	if err != nil {
		t.Fatalf("retry reverse: %v", err)
	}
	if first.ID != second.ID {
		t.Fatalf("retry created another reversal: first=%s second=%s", first.ID, second.ID)
	}
	if len(repo.byID) != 2 {
		t.Fatalf("expected original plus one reversal, got %d rows", len(repo.byID))
	}
	if entry.Status != transaction.StatusReversed {
		t.Fatalf("expected terminal REVERSED status, got %s", entry.Status)
	}
	if _, err := svc.Settle(context.Background(), entry.ID, "tenant-1", nil, "PIX"); !errors.Is(err, transaction.ErrInvalidStatusTransition) {
		t.Fatalf("reversed transaction must not be reopened by settle, got %v", err)
	}
}

func TestTransactionUpdate_CannotLeaveReversedState(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
	entry.Status = transaction.StatusReversed
	if err := repo.Create(context.Background(), entry); err != nil {
		t.Fatalf("seed: %v", err)
	}

	updated := *entry
	updated.Status = transaction.StatusPending
	if err := svc.Update(context.Background(), &updated); !errors.Is(err, transaction.ErrInvalidStatusTransition) {
		t.Fatalf("expected terminal-state error, got %v", err)
	}
	if entry.Status != transaction.StatusReversed {
		t.Fatalf("stored transaction was reopened: %s", entry.Status)
	}
}

func TestTransactionDelete_RejectsImmutableFinancialRows(t *testing.T) {
	tests := []struct {
		name   string
		status transaction.Status
		source string
	}{
		{name: "source linked pending", status: transaction.StatusPending, source: "event-1"},
		{name: "paid manual", status: transaction.StatusPaid},
		{name: "reversed manual", status: transaction.StatusReversed},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := newStoringTxRepo()
			svc := NewTransactionService(repo)
			entry := transaction.New("contract-1", transaction.TypeReceita, "Lançamento", 100, time.Now(), "tenant-1")
			entry.Status = tt.status
			entry.SourceEventID = tt.source
			if err := repo.Create(context.Background(), entry); err != nil {
				t.Fatalf("seed: %v", err)
			}

			err := svc.Delete(context.Background(), entry.ID, entry.TenantID)
			if !errors.Is(err, transaction.ErrInvalidStatusTransition) {
				t.Fatalf("Delete() error = %v, want immutable lifecycle conflict", err)
			}
			if repo.byID[entry.ID] == nil {
				t.Fatal("immutable transaction was deleted")
			}
		})
	}
}

func TestTransactionDelete_AllowsUnsettledUnsourcedManualRow(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	entry := transaction.New("", transaction.TypeDespesa, "Rascunho manual", 100, time.Now(), "tenant-1")
	if err := repo.Create(context.Background(), entry); err != nil {
		t.Fatalf("seed: %v", err)
	}

	if err := svc.Delete(context.Background(), entry.ID, entry.TenantID); err != nil {
		t.Fatalf("Delete() error = %v", err)
	}
	if repo.byID[entry.ID] != nil {
		t.Fatal("manual pending transaction was not deleted")
	}
}
