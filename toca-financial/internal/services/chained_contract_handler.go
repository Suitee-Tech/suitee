package services

import (
	"context"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
)

// ChainedContractHandler composes the contract.signed pipeline as a
// sequence of independent sub-handlers. Each sub-handler owns its own
// dependency surface (see charge_issuance_handler.go,
// owner_transfer_handler.go, broker_commission_handler.go,
// cross_company_handler.go) so each one can be unit-tested in isolation.
//
// Sequence + failure policy:
//
//  1. ChargeIssuance — fail-fast for the underlying charges (rental
//     config / sale billing plan / legacy fallback). The rental
//     aggregate is wrapped in BestEffortError and routed to audit, not
//     aborted, so existing behaviour is preserved.
//  2. OwnerTransfer — fail-fast. Without the transfer row the owner-side
//     ledger is incomplete and downstream financial reporting breaks.
//  3. CrossCompany — fully best-effort. Runs BEFORE broker commission so
//     it can reduce p.CommissionPct to the closing company's share; the
//     broker step distributes only the reduced portion.
//   4. BrokerCommission — fail-fast for the Transaction ledger writes;
//      Commission entities are best-effort and routed to audit. Receives
//      the already-reduced p.CommissionPct from the CrossCompany step.
//   5. PayoutProvisioning — best-effort. Creates payout_orders linked to
//      commissions. Runs inside the same DB transaction as the rest of
//      the chain. Failures are routed to audit for outbox-style retry.
//
// Best-effort sub-failures are surfaced via audit.Record
// (action="contract.financials.best_effort_failed") so operators can
// drive a backfill, instead of being silently logged at WARN.
type ChainedContractHandler struct {
	chargeIssuance    *ChargeIssuanceHandler
	ownerTransfer     *OwnerTransferHandler
	brokerCommission  *BrokerCommissionHandler
	crossCompany      *CrossCompanyHandler
	payoutProvisioning *PayoutProvisioningStep
	db                *database.PostgresDB
}

// NewChainedContractHandler composes the sub-handlers. crossCompany
// may be nil — production wiring builds one even when the cross-repo is
// missing (the handler is a no-op in that case).
func NewChainedContractHandler(
	chargeIssuance *ChargeIssuanceHandler,
	ownerTransfer *OwnerTransferHandler,
	brokerCommission *BrokerCommissionHandler,
	crossCompany *CrossCompanyHandler,
) *ChainedContractHandler {
	return &ChainedContractHandler{
		chargeIssuance:   chargeIssuance,
		ownerTransfer:    ownerTransfer,
		brokerCommission: brokerCommission,
		crossCompany:     crossCompany,
	}
}

// WithDB enables transactional execution. When set, Handle() wraps all
// pipeline steps in a single SQL transaction: if any step fails, every
// preceding write is rolled back atomically. Without it, steps commit
// independently (legacy behaviour).
func (h *ChainedContractHandler) WithDB(db *database.PostgresDB) *ChainedContractHandler {
	h.db = db
	return h
}

// WithPayoutProvisioning injects the payout step into the chain. When set,
// payout_orders are created inside the same transaction as the rest of the
// pipeline, removing the split-brain risk between ledger and payout.
func (h *ChainedContractHandler) WithPayoutProvisioning(step *PayoutProvisioningStep) *ChainedContractHandler {
	h.payoutProvisioning = step
	return h
}

// Handle runs the pipeline inside a single SQL transaction when WithDB
// was called. Returns the first fail-fast error from any sub-handler.
// Best-effort errors are reported via audit and do NOT abort the chain.
func (h *ChainedContractHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	if h.db == nil {
		return h.handleSteps(ctx, in)
	}
	return h.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
		return h.handleSteps(database.WithTx(ctx, tx), in)
	})
}

// handleSteps executes the 4 pipeline steps sequentially.
func (h *ChainedContractHandler) handleSteps(ctx context.Context, in ContractFinancialsInput) error {
	// Trace ID = event ID para correlação de todos os logs do pipeline
	traceFields := map[string]interface{}{
		"trace_id":     in.EventID,
		"deal_id":      in.Payload.DealID,
		"contract_id":  in.Payload.ContractID,
		"deal_type":    in.Payload.Type,
		"deal_value":   in.Payload.Value,
		"commission_pct": in.Payload.CommissionPct,
	}
	logger.Info("Commission pipeline started", traceFields)

	if err := h.runStep(ctx, in, "charge_issuance", h.chargeIssuance.Handle); err != nil {
		logger.Error("Commission pipeline aborted at charge_issuance", mergeFields(traceFields, "error", err.Error()))
		return err
	}
	if err := h.runStep(ctx, in, "owner_transfer", h.ownerTransfer.Handle); err != nil {
		logger.Error("Commission pipeline aborted at owner_transfer", mergeFields(traceFields, "error", err.Error()))
		return err
	}
	if h.crossCompany != nil {
		if err := h.runStep(ctx, in, "cross_company", h.crossCompany.Handle); err != nil {
			logger.Error("Commission pipeline aborted at cross_company", mergeFields(traceFields, "error", err.Error()))
			return err
		}
	}
	if err := h.runStep(ctx, in, "broker_commission", h.brokerCommission.Handle); err != nil {
		logger.Error("Commission pipeline aborted at broker_commission", mergeFields(traceFields, "error", err.Error()))
		return err
	}
	if h.payoutProvisioning != nil {
		if err := h.runStep(ctx, in, "payout_provisioning", h.payoutProvisioning.Handle); err != nil {
			logger.Error("Commission pipeline aborted at payout_provisioning", mergeFields(traceFields, "error", err.Error()))
			return err
		}
	}

	logger.Info("Commission pipeline completed successfully", traceFields)
	return nil
}

// mergeFields creates a shallow copy of fields and adds a key-value pair.
func mergeFields(fields map[string]interface{}, k string, v interface{}) map[string]interface{} {
	merged := make(map[string]interface{}, len(fields)+1)
	for key, val := range fields {
		merged[key] = val
	}
	merged[k] = v
	return merged
}

// runStep executes a single step and unwraps BestEffortError: when the
// returned error is best-effort, the chain continues and audit records
// the failure for observability. Any other error is returned to abort.
func (h *ChainedContractHandler) runStep(ctx context.Context, in ContractFinancialsInput, step string, run func(context.Context, ContractFinancialsInput) error) error {
	err := run(ctx, in)
	if err == nil {
		return nil
	}
	if be, ok := AsBestEffort(err); ok {
		recordBestEffortFailure(ctx, in, step, be)
		return nil
	}
	return err
}

// recordBestEffortFailure routes a BestEffortError into the audit
// trail so backfill tooling can pick it up. Kept free-standing so the
// sub-handlers don't need to know about the audit shape.
func recordBestEffortFailure(ctx context.Context, in ContractFinancialsInput, step string, be *BestEffortError) {
	p := in.Payload
	audit.Record(ctx, audit.Entry{
		Action:     "contract.financials.best_effort_failed",
		EntityType: "ContractFinancials",
		EntityID:   p.ContractID,
		Metadata: map[string]any{
			"step":           step,
			"phase":          be.Phase,
			"error":          be.Err.Error(),
			"deal_id":        p.DealID,
			"tenant_id":      p.TenantID,
			"deal_type":      p.Type,
			"source_trigger": "contract.signed",
		},
	})
}
