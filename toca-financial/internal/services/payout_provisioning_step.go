package services

import (
	"context"
	"fmt"
	"log"
)

// PayoutProvisioningStep is the 5th and final step of the contract.signed
// pipeline. It wraps PayoutOrchestrationService.OnContractSigned so that
// payout_orders are created inside the same DB transaction as the ledger
// and commission rows.
//
// Best-effort policy: payout failures do NOT roll back the commission
// ledger — the source_event_id idempotency on payout_order creation
// ensures safe retry. Failures are logged at ERROR and routed to audit
// so operators can re-trigger.
type PayoutProvisioningStep struct {
	orchestration *PayoutOrchestrationService
}

// NewPayoutProvisioningStep creates the chain adapter for payout.
func NewPayoutProvisioningStep(orchestration *PayoutOrchestrationService) *PayoutProvisioningStep {
	return &PayoutProvisioningStep{orchestration: orchestration}
}

// Handle delegates to PayoutOrchestrationService.OnContractSigned.
// Failures are wrapped in BestEffortError so the chain treats this step
// as non-blocking.
func (s *PayoutProvisioningStep) Handle(ctx context.Context, in ContractFinancialsInput) error {
	if s.orchestration == nil {
		return nil
	}
	if err := s.orchestration.OnContractSigned(ctx, in); err != nil {
		log.Printf("[ERROR] payout provisioning failed for contract %s: %v", in.Payload.ContractID, err)
		return &BestEffortError{
			Phase: "payout_provisioning",
			Err:   fmt.Errorf("payout provisioning failed for contract %s: %v", in.Payload.ContractID, err),
		}
	}
	return nil
}
