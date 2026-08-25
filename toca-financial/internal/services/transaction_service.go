package services

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

type TransactionService struct {
	repo                    transaction.RepositoryInterface
	db                      *database.PostgresDB
	manualCommissionService *CommissionService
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

// WithManualCommissionService makes the manual transaction batch the single
// write boundary for its Commission obligations. Production must configure it
// together with WithDB so both repositories participate in the same SQL tx.
func (s *TransactionService) WithManualCommissionService(commissions *CommissionService) *TransactionService {
	s.manualCommissionService = commissions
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
	if t == nil {
		return fmt.Errorf("transaction is required")
	}
	// Manual journal entries (entradas/saídas avulsas) may have no contract, as
	// long as they carry a description or category so the ledger stays
	// meaningful. Event-driven callers always pass a contract_id.
	if t.ContractID == "" && strings.TrimSpace(t.Description) == "" && strings.TrimSpace(t.Category) == "" {
		return fmt.Errorf("a manual transaction requires a description or category when contract_id is empty")
	}
	if err := t.Validate(); err != nil {
		return err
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
	BrokerID      string  `json:"broker_id,omitempty"`
	Role          string  `json:"role,omitempty"`
}

// BatchCreateOutput wraps the result of a batch insert.
type BatchCreateOutput struct {
	Transaction *transaction.Transaction `json:"transaction"`
	Index       int                      `json:"index"`
	Error       string                   `json:"error,omitempty"`
}

// ManualCommissionInput is an obligation materialized together with a manual
// ledger batch. Values are magnitudes; role/type carries economic direction.
type ManualCommissionInput struct {
	DealID     string  `json:"deal_id"`
	ContractID string  `json:"contract_id,omitempty"`
	BrokerID   string  `json:"broker_id"`
	Role       string  `json:"role,omitempty"`
	Percentage float64 `json:"percentage,omitempty"`
	Amount     float64 `json:"amount"`
}

// ManualCommissionRetentionInput records the intentional part of a receipt's
// commission pool retained as agency revenue. It participates in validation
// and idempotency, but never materializes a Commission payable or a separate
// commission Transaction line.
type ManualCommissionRetentionInput struct {
	Percentage float64 `json:"percentage"`
	Amount     float64 `json:"amount"`
}

var manualCommissionRoles = map[string]struct{}{
	"captador":    {},
	"co_captador": {},
	"visitador":   {},
	"atendente":   {},
	"fechamento":  {},
}

type manualCommissionMirrorKey struct {
	contractID string
	brokerID   string
	role       string
	amount     int64
}

func manualTransactionMirrorKey(item BatchCreateInput) manualCommissionMirrorKey {
	return manualCommissionMirrorKey{
		contractID: strings.TrimSpace(item.ContractID),
		brokerID:   strings.TrimSpace(item.BrokerID),
		role:       strings.ToLower(strings.TrimSpace(item.Role)),
		amount:     int64(math.Round(item.Value * 100)),
	}
}

func manualAggregateMirrorKey(item ManualCommissionInput) manualCommissionMirrorKey {
	return manualCommissionMirrorKey{
		contractID: strings.TrimSpace(item.ContractID),
		brokerID:   strings.TrimSpace(item.BrokerID),
		role:       strings.ToLower(strings.TrimSpace(item.Role)),
		amount:     int64(math.Round(item.Amount * 100)),
	}
}

// BatchCreatePosting atomically persists the manual ledger lines and every
// linked Commission. The ordinary transaction-only endpoint remains valid,
// while a request with commissions fails closed if no shared DB transaction is
// configured.
func (s *TransactionService) BatchCreatePosting(ctx context.Context, tenantID, operationKey string, items []BatchCreateInput, commissions []ManualCommissionInput, retention *ManualCommissionRetentionInput) ([]BatchCreateOutput, error) {
	tenantID = strings.TrimSpace(tenantID)
	operationKey = strings.TrimSpace(operationKey)
	if operationKey == "" {
		return nil, transaction.ErrBatchOperationKeyRequired
	}
	if tenantID == "" {
		return nil, fmt.Errorf("%w: tenant_id is required", transaction.ErrBatchValidation)
	}
	if len(commissions) == 0 {
		if retention != nil {
			return nil, fmt.Errorf("%w: commission_retention requires broker commissions", transaction.ErrBatchValidation)
		}
		if err := validateCommissionMirrors(items, nil); err != nil {
			return nil, err
		}
		return s.BatchCreate(ctx, tenantID, operationKey, items)
	}
	if s.manualCommissionService == nil {
		return nil, fmt.Errorf("manual commission persistence is not configured")
	}
	receiptContractID, err := manualCommissionReceiptContract(items)
	if err != nil {
		return nil, err
	}
	hasReceipt := receiptContractID != ""
	normalizedCommissions := make([]ManualCommissionInput, len(commissions))
	var rawPercentageTotal float64
	for i, item := range commissions {
		item.DealID = strings.TrimSpace(item.DealID)
		item.ContractID = strings.TrimSpace(item.ContractID)
		item.BrokerID = strings.TrimSpace(item.BrokerID)
		item.Role = strings.ToLower(strings.TrimSpace(item.Role))
		if item.DealID == "" || item.BrokerID == "" {
			return nil, fmt.Errorf("%w: commission %d requires deal_id and broker_id", transaction.ErrBatchValidation, i)
		}
		if hasReceipt && item.ContractID != receiptContractID {
			return nil, fmt.Errorf("%w: commission %d contract_id %q does not match receipt contract_id %q", transaction.ErrBatchValidation, i, item.ContractID, receiptContractID)
		}
		if item.Role == "imobiliaria" {
			return nil, fmt.Errorf("%w: commission %d cannot make agency retention a payable", transaction.ErrBatchValidation, i)
		}
		if _, ok := manualCommissionRoles[item.Role]; !ok {
			return nil, fmt.Errorf("%w: commission %d requires a valid role", transaction.ErrBatchValidation, i)
		}
		if item.Amount <= 0 || math.IsNaN(item.Amount) || math.IsInf(item.Amount, 0) {
			return nil, fmt.Errorf("%w: commission %d amount must be positive and finite", transaction.ErrBatchValidation, i)
		}
		if !hasCentPrecision(item.Amount) {
			return nil, fmt.Errorf("%w: commission %d amount must have at most two decimal places", transaction.ErrBatchValidation, i)
		}
		if item.Percentage < 0 || item.Percentage > 100 || math.IsNaN(item.Percentage) || math.IsInf(item.Percentage, 0) {
			return nil, fmt.Errorf("%w: commission %d percentage must be between 0 and 100", transaction.ErrBatchValidation, i)
		}
		if hasReceipt && item.Percentage <= 0 {
			return nil, fmt.Errorf("%w: commission %d percentage must be in (0, 100] for a receipt distribution", transaction.ErrBatchValidation, i)
		}
		rawPercentageTotal += item.Percentage
		normalizedCommissions[i] = item
	}
	percentageTotal := roundManualCommissionPercentage(rawPercentageTotal)
	// Manual Commission entities are liabilities payable to brokers. Agency
	// retention is an explicit command component: it closes the distribution
	// and the fingerprint without becoming a payable or ledger mirror.
	if hasReceipt && len(normalizedCommissions) > 0 && percentageTotal <= 0 {
		return nil, fmt.Errorf("%w: commission percentages must total more than 0%%", transaction.ErrBatchValidation)
	}
	if percentageTotal > 100.01 {
		return nil, fmt.Errorf("%w: commission percentages total %.4f%%, above 100%%", transaction.ErrBatchValidation, percentageTotal)
	}
	normalizedRetention, err := validateManualCommissionRetention(hasReceipt, percentageTotal, rawPercentageTotal, normalizedCommissions, retention)
	if err != nil {
		return nil, err
	}
	if err := validateCommissionMirrors(items, normalizedCommissions); err != nil {
		return nil, err
	}

	work := func(execCtx context.Context) ([]BatchCreateOutput, error) {
		outputs, retry, err := s.batchCreate(execCtx, tenantID, operationKey, items, normalizedCommissions, normalizedRetention)
		if err != nil {
			return nil, err
		}
		ledgerTransactionIDs, err := bindManualCommissionLedgerTransactions(outputs, normalizedCommissions)
		if err != nil {
			return nil, err
		}
		if err := s.verifyManualCommissionCardinality(execCtx, tenantID, operationKey, normalizedCommissions, ledgerTransactionIDs, retry); err != nil {
			return nil, err
		}
		for i, item := range normalizedCommissions {
			sourceID := events.DeriveNotificationID(operationKey, "manual_commission", tenantID, strconv.Itoa(i))
			created, err := s.manualCommissionService.createWithRoleFromEventAndLedger(
				execCtx, sourceID, item.DealID, item.BrokerID, item.ContractID,
				item.Role, item.Percentage, item.Amount, tenantID, "", "", "", "", ledgerTransactionIDs[i],
			)
			if err != nil {
				return nil, fmt.Errorf("create manual commission %d: %w", i, err)
			}
			if !sameManualCommission(created, item, tenantID, sourceID, ledgerTransactionIDs[i]) {
				return nil, fmt.Errorf("%w: commission %d", transaction.ErrBatchIdempotencyConflict, i)
			}
		}
		return outputs, nil
	}

	if database.TxFromCtx(ctx) != nil {
		return work(ctx)
	}
	if s.db == nil {
		return nil, fmt.Errorf("atomic manual posting requires a database transaction")
	}
	var outputs []BatchCreateOutput
	err = s.db.RunInTx(ctx, func(dbTx *sqlx.Tx) error {
		var err error
		outputs, err = work(database.WithTx(ctx, dbTx))
		return err
	})
	return outputs, err
}

func manualCommissionReceiptContract(items []BatchCreateInput) (string, error) {
	receiptContractID := ""
	for i, item := range items {
		if transaction.Type(strings.TrimSpace(item.Type)) != transaction.TypeReceita {
			continue
		}
		contractID := strings.TrimSpace(item.ContractID)
		if contractID == "" {
			return "", fmt.Errorf("%w: receipt transaction %d requires contract_id when commissions are distributed", transaction.ErrBatchValidation, i)
		}
		if receiptContractID == "" {
			receiptContractID = contractID
			continue
		}
		if receiptContractID != contractID {
			return "", fmt.Errorf("%w: receipt commission distribution cannot span contracts %q and %q", transaction.ErrBatchValidation, receiptContractID, contractID)
		}
	}
	return receiptContractID, nil
}

func roundManualCommissionPercentage(value float64) float64 {
	return math.Round(value*10_000) / 10_000
}

func validateManualCommissionRetention(hasReceipt bool, brokerPercentageTotal, rawBrokerPercentageTotal float64, commissions []ManualCommissionInput, retention *ManualCommissionRetentionInput) (*ManualCommissionRetentionInput, error) {
	if !hasReceipt {
		if retention != nil {
			return nil, fmt.Errorf("%w: commission_retention requires a receipt", transaction.ErrBatchValidation)
		}
		return nil, nil
	}

	if retention == nil {
		if brokerPercentageTotal >= 100 && brokerPercentageTotal <= 100.01 {
			return nil, nil
		}
		return nil, fmt.Errorf("%w: commission_retention is required for the remaining %.4f%%", transaction.ErrBatchValidation, 100-brokerPercentageTotal)
	}
	if brokerPercentageTotal >= 100 {
		return nil, fmt.Errorf("%w: commission_retention is not allowed when broker commissions already total 100%%", transaction.ErrBatchValidation)
	}

	normalized := *retention
	normalized.Percentage = roundManualCommissionPercentage(normalized.Percentage)
	if math.IsNaN(normalized.Percentage) || math.IsInf(normalized.Percentage, 0) || normalized.Percentage <= 0 || normalized.Percentage > 100 {
		return nil, fmt.Errorf("%w: commission_retention percentage must be greater than 0 and at most 100", transaction.ErrBatchValidation)
	}
	expectedRetentionPercentage := roundManualCommissionPercentage(100 - brokerPercentageTotal)
	if math.Abs(normalized.Percentage-expectedRetentionPercentage) > 0.0000001 {
		return nil, fmt.Errorf("%w: commission_retention percentage is %.4f%%, want the exact %.4f%% remainder", transaction.ErrBatchValidation, normalized.Percentage, expectedRetentionPercentage)
	}
	if math.IsNaN(normalized.Amount) || math.IsInf(normalized.Amount, 0) || normalized.Amount < 0 {
		return nil, fmt.Errorf("%w: commission_retention amount must be non-negative and finite", transaction.ErrBatchValidation)
	}
	if !hasCentPrecision(normalized.Amount) {
		return nil, fmt.Errorf("%w: commission_retention amount must have at most two decimal places", transaction.ErrBatchValidation)
	}

	var brokerAmountCents int64
	for _, item := range commissions {
		brokerAmountCents += int64(math.Round(item.Amount * 100))
	}
	retentionAmountCents := int64(math.Round(normalized.Amount * 100))
	poolCents := brokerAmountCents + retentionAmountCents
	expectedBrokerCents := int64(math.Round(float64(poolCents) * brokerPercentageTotal / 100))
	if brokerAmountCents != expectedBrokerCents {
		return nil, fmt.Errorf("%w: broker commission amount is %d cents, want %d cents for %.4f%% of the %d-cent pool", transaction.ErrBatchValidation, brokerAmountCents, expectedBrokerCents, brokerPercentageTotal, poolCents)
	}
	expectedCommissionCents := allocateManualCommissionCents(expectedBrokerCents, commissions, rawBrokerPercentageTotal)
	for i, item := range commissions {
		actualCents := int64(math.Round(item.Amount * 100))
		if actualCents != expectedCommissionCents[i] {
			return nil, fmt.Errorf("%w: commission %d amount is %d cents, want %d cents from the deterministic broker allocation", transaction.ErrBatchValidation, i, actualCents, expectedCommissionCents[i])
		}
	}
	return &normalized, nil
}

func allocateManualCommissionCents(brokerPoolCents int64, commissions []ManualCommissionInput, percentageTotal float64) []int64 {
	allocated := make([]int64, len(commissions))
	if brokerPoolCents <= 0 || len(commissions) == 0 || percentageTotal <= 0 {
		return allocated
	}
	type remainderRank struct {
		index    int
		fraction float64
	}
	ranks := make([]remainderRank, len(commissions))
	var floorTotal int64
	for i, item := range commissions {
		exact := float64(brokerPoolCents) * item.Percentage / percentageTotal
		floorCents := int64(math.Floor(exact))
		allocated[i] = floorCents
		floorTotal += floorCents
		ranks[i] = remainderRank{index: i, fraction: exact - float64(floorCents)}
	}
	sort.Slice(ranks, func(i, j int) bool {
		if ranks[i].fraction == ranks[j].fraction {
			return ranks[i].index < ranks[j].index
		}
		return ranks[i].fraction > ranks[j].fraction
	})
	for remainder := brokerPoolCents - floorTotal; remainder > 0; remainder-- {
		allocated[ranks[(brokerPoolCents-floorTotal-remainder)%int64(len(ranks))].index]++
	}
	return allocated
}

func validateCommissionMirrors(items []BatchCreateInput, commissions []ManualCommissionInput) error {
	ledgerCounts := make(map[manualCommissionMirrorKey]int)
	commissionCounts := make(map[manualCommissionMirrorKey]int)
	for i, item := range items {
		if transaction.Type(strings.TrimSpace(item.Type)) != transaction.TypeComissao {
			continue
		}
		key := manualTransactionMirrorKey(item)
		if key.brokerID == "" {
			return fmt.Errorf("%w: commission transaction %d requires broker_id", transaction.ErrBatchValidation, i)
		}
		if key.role == "imobiliaria" {
			return fmt.Errorf("%w: commission transaction %d cannot make agency retention a payable", transaction.ErrBatchValidation, i)
		}
		if _, ok := manualCommissionRoles[key.role]; !ok {
			return fmt.Errorf("%w: commission transaction %d requires a valid role", transaction.ErrBatchValidation, i)
		}
		ledgerCounts[key]++
	}
	for _, item := range commissions {
		key := manualAggregateMirrorKey(item)
		commissionCounts[key]++
	}
	if len(ledgerCounts) != len(commissionCounts) {
		return fmt.Errorf("%w: commission transactions and aggregates must match one-to-one", transaction.ErrBatchValidation)
	}
	for key, expected := range commissionCounts {
		if ledgerCounts[key] != expected {
			return fmt.Errorf("%w: commission mirror mismatch for contract %q broker %q role %q amount_cents %d", transaction.ErrBatchValidation, key.contractID, key.brokerID, key.role, key.amount)
		}
	}
	return nil
}

func bindManualCommissionLedgerTransactions(outputs []BatchCreateOutput, commissions []ManualCommissionInput) ([]string, error) {
	ledgerIDs := make(map[manualCommissionMirrorKey][]string)
	for _, output := range outputs {
		if output.Transaction == nil || output.Transaction.Type != transaction.TypeComissao {
			continue
		}
		key := manualCommissionMirrorKey{
			contractID: strings.TrimSpace(output.Transaction.ContractID),
			brokerID:   strings.TrimSpace(output.Transaction.BrokerID),
			role:       strings.ToLower(strings.TrimSpace(output.Transaction.Role)),
			amount:     int64(math.Round(output.Transaction.Value * 100)),
		}
		ledgerIDs[key] = append(ledgerIDs[key], output.Transaction.ID)
	}

	bound := make([]string, len(commissions))
	for i, item := range commissions {
		key := manualAggregateMirrorKey(item)
		candidates := ledgerIDs[key]
		if len(candidates) == 0 {
			return nil, fmt.Errorf("%w: commission %d has no deterministic ledger mirror", transaction.ErrBatchValidation, i)
		}
		bound[i] = candidates[0]
		ledgerIDs[key] = candidates[1:]
	}
	return bound, nil
}

func sameManualCommission(created *commission.Commission, expected ManualCommissionInput, tenantID, sourceID, ledgerTransactionID string) bool {
	if created == nil {
		return false
	}
	return created.TenantID == tenantID &&
		created.SourceEventID == sourceID &&
		created.LedgerTransactionID == ledgerTransactionID &&
		created.DealID == strings.TrimSpace(expected.DealID) &&
		created.ContractID == strings.TrimSpace(expected.ContractID) &&
		created.BrokerID == strings.TrimSpace(expected.BrokerID) &&
		strings.EqualFold(strings.TrimSpace(created.Role), strings.TrimSpace(expected.Role)) &&
		math.Abs(created.Percentage-expected.Percentage) <= 0.0001 &&
		math.Abs(created.Amount-expected.Amount) <= 0.005
}

func (s *TransactionService) verifyManualCommissionCardinality(ctx context.Context, tenantID, operationKey string, expected []ManualCommissionInput, ledgerTransactionIDs []string, retry bool) error {
	for i, item := range expected {
		sourceID := events.DeriveNotificationID(operationKey, "manual_commission", tenantID, strconv.Itoa(i))
		existing, err := s.manualCommissionService.repo.GetBySourceEventID(ctx, tenantID, sourceID)
		if err != nil {
			return fmt.Errorf("lookup manual commission %d: %w", i, err)
		}
		if retry {
			if existing == nil || !sameManualCommission(existing, item, tenantID, sourceID, ledgerTransactionIDs[i]) {
				return fmt.Errorf("%w: commission %d", transaction.ErrBatchIdempotencyConflict, i)
			}
			continue
		}
		if existing != nil {
			return fmt.Errorf("%w: commission %d exists without its posting", transaction.ErrBatchIdempotencyConflict, i)
		}
	}

	extraSourceID := events.DeriveNotificationID(operationKey, "manual_commission", tenantID, strconv.Itoa(len(expected)))
	extra, err := s.manualCommissionService.repo.GetBySourceEventID(ctx, tenantID, extraSourceID)
	if err != nil {
		return fmt.Errorf("lookup extra manual commission: %w", err)
	}
	if extra != nil {
		return fmt.Errorf("%w: posting has more commissions than the retried command", transaction.ErrBatchIdempotencyConflict)
	}
	return nil
}

// BatchCreate writes an atomic manual posting. The operation key is mandatory
// and produces stable posting and source IDs per line. Every item is validated
// before the repository is called; a retry returns the rows already persisted
// under those source IDs rather than fresh request-side objects.
func (s *TransactionService) BatchCreate(ctx context.Context, tenantID string, operationKey string, items []BatchCreateInput) ([]BatchCreateOutput, error) {
	if database.TxFromCtx(ctx) != nil || s.db == nil {
		outputs, _, err := s.batchCreate(ctx, tenantID, operationKey, items, nil, nil)
		return outputs, err
	}

	var outputs []BatchCreateOutput
	err := s.db.RunInTx(ctx, func(dbTx *sqlx.Tx) error {
		var err error
		outputs, _, err = s.batchCreate(database.WithTx(ctx, dbTx), tenantID, operationKey, items, nil, nil)
		return err
	})
	return outputs, err
}

func (s *TransactionService) batchCreate(ctx context.Context, tenantID string, operationKey string, items []BatchCreateInput, commissions []ManualCommissionInput, retention *ManualCommissionRetentionInput) ([]BatchCreateOutput, bool, error) {
	tenantID = strings.TrimSpace(tenantID)
	operationKey = strings.TrimSpace(operationKey)
	if operationKey == "" {
		return nil, false, transaction.ErrBatchOperationKeyRequired
	}
	if tenantID == "" {
		return nil, false, fmt.Errorf("%w: tenant_id is required", transaction.ErrBatchValidation)
	}
	if len(items) == 0 {
		return nil, false, fmt.Errorf("%w: batch must contain at least one item", transaction.ErrBatchValidation)
	}

	// Keep the pre-existing non-empty-key source derivation stable so retries of
	// batches posted before this hardening still hit the same unique index row.
	operationID := events.DeriveNotificationID(operationKey, "batch", tenantID)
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
		if math.IsNaN(item.Value) || math.IsInf(item.Value, 0) {
			outputs[i].Error = "transaction value must be finite"
			validationErrors = append(validationErrors, fmt.Sprintf("item %d: %s", i, outputs[i].Error))
			continue
		}
		if !hasCentPrecision(item.Value) {
			outputs[i].Error = "transaction value must have at most two decimal places"
			validationErrors = append(validationErrors, fmt.Sprintf("item %d: %s", i, outputs[i].Error))
			continue
		}
		tx := transaction.New(item.ContractID, tt, item.Description, item.Value, date, tenantID)
		tx.Category = item.Category
		tx.PaymentMethod = item.PaymentMethod
		tx.BrokerID = strings.TrimSpace(item.BrokerID)
		tx.Role = strings.ToLower(strings.TrimSpace(item.Role))

		lineIndex := strconv.Itoa(i)
		tx.OperationID = operationID
		tx.SourceEventID = events.DeriveNotificationID(operationID, "batch_line", lineIndex)
		tx.ID = events.DeriveNotificationID(tx.SourceEventID, "posting")
		tx.PostingID = tx.ID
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
		return outputs, false, fmt.Errorf("%w: %s", transaction.ErrBatchValidation, strings.Join(validationErrors, "; "))
	}

	fingerprint := manualPostingFingerprint(txs, commissions, retention)
	for _, tx := range txs {
		tx.BatchFingerprint = fingerprint
		tx.BatchLineCount = len(txs)
		tx.CommissionCount = len(commissions)
	}

	// Production serializes every command sharing an idempotency key before
	// examining or writing rows. This closes the race where two concurrent
	// requests with different cardinalities both observe an empty operation.
	if s.db != nil && database.TxFromCtx(ctx) != nil {
		lockKey := tenantID + ":manual-posting:" + operationKey
		if _, err := s.db.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", lockKey); err != nil {
			return nil, false, fmt.Errorf("lock manual posting: %w", err)
		}
	}

	canonicalOutputs, retry, err := s.preflightBatch(ctx, tenantID, operationID, txs)
	if err != nil {
		return nil, false, err
	}
	if retry {
		return canonicalOutputs, true, nil
	}

	if err := s.repo.CreateBatch(ctx, txs); err != nil {
		return nil, false, fmt.Errorf("batch create: %w", err)
	}

	// Always read the committed rows back. On a retry the INSERTs are no-ops on
	// the source_event_id index, so these are the canonical original entities.
	for i, tx := range txs {
		canonical, err := s.repo.GetBySourceEventID(ctx, tenantID, tx.SourceEventID)
		if err != nil {
			return nil, false, fmt.Errorf("batch canonical lookup for item %d: %w", i, err)
		}
		if canonical == nil {
			return nil, false, fmt.Errorf("batch canonical lookup for item %d returned no transaction", i)
		}
		if !sameBatchTransaction(canonical, tx) || !sameBatchManifest(canonical, tx) {
			return nil, false, fmt.Errorf("%w: transaction item %d", transaction.ErrBatchIdempotencyConflict, i)
		}
		outputs[i].Transaction = canonical
	}

	return outputs, false, nil
}

func (s *TransactionService) preflightBatch(ctx context.Context, tenantID, operationID string, expected []*transaction.Transaction) ([]BatchCreateOutput, bool, error) {
	canonical := make([]*transaction.Transaction, len(expected))
	found := 0
	for i, tx := range expected {
		persisted, err := s.repo.GetBySourceEventID(ctx, tenantID, tx.SourceEventID)
		if err != nil {
			return nil, false, fmt.Errorf("batch preflight lookup for item %d: %w", i, err)
		}
		canonical[i] = persisted
		if persisted != nil {
			found++
		}
	}

	extraSourceID := events.DeriveNotificationID(operationID, "batch_line", strconv.Itoa(len(expected)))
	extra, err := s.repo.GetBySourceEventID(ctx, tenantID, extraSourceID)
	if err != nil {
		return nil, false, fmt.Errorf("batch preflight lookup for extra item: %w", err)
	}
	if extra != nil {
		return nil, false, fmt.Errorf("%w: posting has more transaction lines than the retried command", transaction.ErrBatchIdempotencyConflict)
	}
	if found == 0 {
		return nil, false, nil
	}
	if found != len(expected) {
		return nil, false, fmt.Errorf("%w: posting has a partial or different transaction set", transaction.ErrBatchIdempotencyConflict)
	}

	outputs := make([]BatchCreateOutput, len(expected))
	for i := range expected {
		if !sameBatchTransaction(canonical[i], expected[i]) || !sameBatchManifest(canonical[i], expected[i]) {
			return nil, false, fmt.Errorf("%w: transaction item %d", transaction.ErrBatchIdempotencyConflict, i)
		}
		outputs[i] = BatchCreateOutput{Transaction: canonical[i], Index: i}
	}
	return outputs, true, nil
}

func sameBatchManifest(canonical, expected *transaction.Transaction) bool {
	if canonical == nil || expected == nil {
		return false
	}
	// Rows from the original batch endpoint predate command manifests. Exact
	// transaction-only retries remain compatible; they may not be augmented
	// with newly introduced Commission side effects under the old key.
	if canonical.BatchFingerprint == "" {
		return expected.CommissionCount == 0
	}
	return canonical.BatchFingerprint == expected.BatchFingerprint &&
		canonical.BatchLineCount == expected.BatchLineCount &&
		canonical.CommissionCount == expected.CommissionCount
}

func manualPostingFingerprint(txs []*transaction.Transaction, commissions []ManualCommissionInput, retention *ManualCommissionRetentionInput) string {
	h := sha256.New()
	version := "v1"
	if retention != nil {
		version = "v2"
	}
	fmt.Fprintf(h, "manual-posting:%s\nlines=%d\ncommissions=%d\n", version, len(txs), len(commissions))
	for i, tx := range txs {
		fmt.Fprintf(h, "tx[%d]=contract:%q,type:%q,description:%q,cents:%d,date:%q,category:%q,payment:%q\n",
			i,
			tx.ContractID,
			tx.Type,
			tx.Description,
			int64(math.Round(tx.Value*100)),
			tx.Date.UTC().Format(time.RFC3339Nano),
			tx.Category,
			tx.PaymentMethod,
		)
		fmt.Fprintf(h, "tx[%d].commission-dimensions=broker:%q,role:%q\n", i, tx.BrokerID, tx.Role)
	}
	for i, item := range commissions {
		fmt.Fprintf(h, "commission[%d]=deal:%q,contract:%q,broker:%q,role:%q,percentage-1e6:%d,cents:%d\n",
			i,
			strings.TrimSpace(item.DealID),
			strings.TrimSpace(item.ContractID),
			strings.TrimSpace(item.BrokerID),
			strings.ToLower(strings.TrimSpace(item.Role)),
			int64(math.Round(item.Percentage*1_000_000)),
			int64(math.Round(item.Amount*100)),
		)
	}
	if retention != nil {
		fmt.Fprintf(h, "commission-retention=percentage-1e6:%d,cents:%d\n",
			int64(math.Round(retention.Percentage*1_000_000)),
			int64(math.Round(retention.Amount*100)),
		)
	}
	return hex.EncodeToString(h.Sum(nil))
}

func sameBatchTransaction(canonical, expected *transaction.Transaction) bool {
	if canonical == nil || expected == nil {
		return false
	}
	// Batch rows created before operation_id/posting_id became explicit still
	// have the same deterministic primary key and source_event_id. Accept that
	// legacy shape for an identical retry, but never accept a different posting
	// or any changed economic payload under the same idempotency key.
	postingMatches := canonical.PostingID == expected.PostingID ||
		(canonical.PostingID == "" && canonical.ID == expected.ID)
	operationMatches := canonical.OperationID == expected.OperationID || canonical.OperationID == ""
	return canonical.ID == expected.ID &&
		postingMatches &&
		operationMatches &&
		canonical.SourceEventID == expected.SourceEventID &&
		canonical.TenantID == expected.TenantID &&
		canonical.ContractID == expected.ContractID &&
		canonical.Type == expected.Type &&
		canonical.Description == expected.Description &&
		canonical.Category == expected.Category &&
		canonical.PaymentMethod == expected.PaymentMethod &&
		canonical.BrokerID == expected.BrokerID &&
		strings.EqualFold(strings.TrimSpace(canonical.Role), strings.TrimSpace(expected.Role)) &&
		canonical.Date.Equal(expected.Date) &&
		math.Abs(canonical.Value-expected.Value) <= 0.005
}

func hasCentPrecision(value float64) bool {
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return false
	}
	scaled := value * 100
	return math.Abs(scaled-math.Round(scaled)) <= 1e-7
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
	if t == nil {
		return fmt.Errorf("transaction is required")
	}
	existing, err := s.repo.GetByID(ctx, t.TenantID, t.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("transaction not found")
	}
	// Source/batch rows are immutable ledger facts. Generic PUT cannot rewrite
	// their amount, dimensions, command manifest, or lifecycle state; settle,
	// cancel and reverse are the only supported corrections.
	if strings.TrimSpace(existing.SourceEventID) != "" ||
		strings.TrimSpace(existing.OperationID) != "" ||
		strings.TrimSpace(existing.BatchFingerprint) != "" {
		return fmt.Errorf("%w: source-linked transactions cannot be edited; use a lifecycle operation", transaction.ErrInvalidStatusTransition)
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
	if err := t.Validate(); err != nil {
		return err
	}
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
	if s.db != nil && database.TxFromCtx(ctx) == nil {
		var settled *transaction.Transaction
		err := s.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
			var err error
			settled, err = s.settleAndSync(database.WithTx(ctx, tx), id, tenantID, paymentDate, method)
			return err
		})
		return settled, err
	}
	return s.settleAndSync(ctx, id, tenantID, paymentDate, method)
}

func (s *TransactionService) settleAndSync(ctx context.Context, id, tenantID string, paymentDate *time.Time, method string) (*transaction.Transaction, error) {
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
	if err := s.requireManualLedgerLifecycle(ctx, t); err != nil {
		return nil, err
	}
	linked, err := s.manualCommissionForLedger(ctx, t)
	if err != nil {
		return nil, err
	}
	// A retried linked lifecycle is idempotent. If an older non-atomic writer
	// left only the Transaction paid, the same command completes the Commission
	// side now instead of rejecting the repair.
	if transaction.CanonicalStatus(t.Status) == transaction.StatusPaid && linked != nil {
		if linked.Status != commission.StatusPaid {
			if _, err := s.manualCommissionService.markPaidFromLedger(ctx, linked, t.PaymentDate); err != nil {
				return nil, fmt.Errorf("mark linked commission %s paid: %w", linked.ID, err)
			}
		}
		return t, nil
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
	if linked != nil {
		if _, err := s.manualCommissionService.markPaidFromLedger(ctx, linked, t.PaymentDate); err != nil {
			return nil, fmt.Errorf("mark linked commission %s paid: %w", linked.ID, err)
		}
	}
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
			reversed, err = s.reverseAndSync(database.WithTx(ctx, tx), id, tenantID, reason, operatorID)
			return err
		})
		return reversed, err
	}
	return s.reverseAndSync(ctx, id, tenantID, reason, operatorID)
}

func (s *TransactionService) reverseAndSync(ctx context.Context, id, tenantID, reason string, operatorID string) (*transaction.Transaction, error) {
	original, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if original == nil || original.TenantID != tenantID {
		return nil, fmt.Errorf("transaction not found")
	}
	if err := s.requireManualLedgerLifecycle(ctx, original); err != nil {
		return nil, err
	}

	reversed, err := s.reverse(ctx, id, tenantID, reason, operatorID)
	if err != nil {
		return nil, err
	}
	linked, err := s.manualCommissionForLedger(ctx, original)
	if err != nil {
		return nil, err
	}
	if linked != nil {
		if _, err := s.manualCommissionService.reverseFromLedger(ctx, linked, reason); err != nil {
			return nil, fmt.Errorf("reverse linked commission %s: %w", linked.ID, err)
		}
	}
	return reversed, nil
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

func isManualCommissionLedger(t *transaction.Transaction) bool {
	return t != nil &&
		t.Type == transaction.TypeComissao &&
		t.CommissionCount > 0 &&
		strings.TrimSpace(t.BatchFingerprint) != ""
}

func (s *TransactionService) requireManualLedgerLifecycle(ctx context.Context, t *transaction.Transaction) error {
	if !isManualCommissionLedger(t) {
		return nil
	}
	if s.manualCommissionService == nil {
		return errors.New("linked manual commission lifecycle is not configured")
	}
	if s.db == nil && database.TxFromCtx(ctx) == nil {
		return errors.New("linked manual commission lifecycle requires a database transaction")
	}
	return nil
}

func (s *TransactionService) manualCommissionForLedger(ctx context.Context, t *transaction.Transaction) (*commission.Commission, error) {
	if t == nil || t.Type != transaction.TypeComissao {
		return nil, nil
	}
	if s.manualCommissionService == nil {
		if isManualCommissionLedger(t) {
			return nil, errors.New("linked manual commission lifecycle is not configured")
		}
		return nil, nil
	}
	linked, err := s.manualCommissionService.commissionByLedgerTransactionID(ctx, t.TenantID, t.ID)
	if err != nil {
		return nil, fmt.Errorf("resolve commission for ledger transaction %s: %w", t.ID, err)
	}
	if linked == nil && isManualCommissionLedger(t) {
		return nil, fmt.Errorf("linked commission for ledger transaction %s not found", t.ID)
	}
	if linked != nil {
		if err := validateManualCommissionLedgerPair(t, linked); err != nil {
			return nil, err
		}
	}
	return linked, nil
}

func validateManualCommissionLedgerPair(t *transaction.Transaction, c *commission.Commission) error {
	if t == nil || c == nil {
		return errors.New("manual commission ledger pair is incomplete")
	}
	if t.TenantID != c.TenantID || t.ID != c.LedgerTransactionID || t.Type != transaction.TypeComissao ||
		t.ContractID != c.ContractID || t.BrokerID != c.BrokerID ||
		!strings.EqualFold(strings.TrimSpace(t.Role), strings.TrimSpace(c.Role)) ||
		math.Abs(t.Value-c.Amount) > 0.005 {
		return fmt.Errorf("manual commission %s diverges from ledger transaction %s", c.ID, t.ID)
	}
	return nil
}

func (s *TransactionService) transactionForCommission(ctx context.Context, c *commission.Commission) (*transaction.Transaction, error) {
	if c == nil || strings.TrimSpace(c.LedgerTransactionID) == "" {
		return nil, errors.New("commission has no ledger_transaction_id")
	}
	t, err := s.repo.GetByID(ctx, c.TenantID, c.LedgerTransactionID)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("linked transaction %s not found", c.LedgerTransactionID)
	}
	if err := validateManualCommissionLedgerPair(t, c); err != nil {
		return nil, err
	}
	return t, nil
}

func (s *TransactionService) settleFromCommission(ctx context.Context, c *commission.Commission, paidAt *time.Time) (*transaction.Transaction, error) {
	t, err := s.transactionForCommission(ctx, c)
	if err != nil {
		return nil, err
	}
	switch transaction.CanonicalStatus(t.Status) {
	case transaction.StatusPaid:
		return t, nil
	case transaction.StatusPending, transaction.StatusOverdue:
	default:
		return nil, fmt.Errorf("%w: linked transaction cannot be settled from %s", transaction.ErrInvalidStatusTransition, t.Status)
	}
	expectedUpdatedAt := t.UpdatedAt
	paymentDate := time.Time{}
	if paidAt != nil {
		paymentDate = *paidAt
	}
	if err := t.MarkPaid(paymentDate, t.PaymentMethod); err != nil {
		return nil, err
	}
	if err := s.updateIfCurrent(ctx, t, expectedUpdatedAt); err != nil {
		return nil, err
	}
	return t, nil
}

func (s *TransactionService) cancelFromCommission(ctx context.Context, c *commission.Commission) (*transaction.Transaction, error) {
	t, err := s.transactionForCommission(ctx, c)
	if err != nil {
		return nil, err
	}
	if transaction.CanonicalStatus(t.Status) == transaction.StatusCancelled {
		return t, nil
	}
	expectedUpdatedAt := t.UpdatedAt
	if err := t.MarkCancelled(); err != nil {
		return nil, err
	}
	if err := s.updateIfCurrent(ctx, t, expectedUpdatedAt); err != nil {
		return nil, err
	}
	return t, nil
}

func (s *TransactionService) reverseFromCommission(ctx context.Context, c *commission.Commission, reason string) (*transaction.Transaction, error) {
	t, err := s.transactionForCommission(ctx, c)
	if err != nil {
		return nil, err
	}
	switch transaction.CanonicalStatus(t.Status) {
	case transaction.StatusPending, transaction.StatusOverdue:
		return s.cancelFromCommission(ctx, c)
	case transaction.StatusPaid:
		return s.reverse(ctx, t.ID, t.TenantID, reason, "commission:"+c.ID)
	case transaction.StatusCancelled:
		return t, nil
	case transaction.StatusReversed:
		reversalSourceEventID := events.DeriveNotificationID("transaction.reversal", t.TenantID, t.ID)
		reversal, lookupErr := s.repo.GetBySourceEventID(ctx, t.TenantID, reversalSourceEventID)
		if lookupErr != nil {
			return nil, lookupErr
		}
		if reversal == nil {
			return nil, fmt.Errorf("reversed transaction %s has no counter-posting", t.ID)
		}
		return reversal, nil
	default:
		return nil, fmt.Errorf("%w: linked transaction has unsupported status %s", transaction.ErrInvalidStatusTransition, t.Status)
	}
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
