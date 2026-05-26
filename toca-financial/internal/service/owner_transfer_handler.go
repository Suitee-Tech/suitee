package service

import (
	"context"
	"fmt"
	"time"
)

// OwnerTransferHandler is the second step of the contract.signed
// pipeline. It records the OwnerTransfer (locador) row that drives the
// monthly admin fee + net amount the property owner is owed.
//
// Always fail-fast: a failed transfer leaves the pipeline in an
// inconsistent state (charges issued, but the owner-side ledger row
// missing), so the upstream broker pump should not run until this is
// fixed.
type OwnerTransferHandler struct {
	transferService *TransferService
}

// NewOwnerTransferHandler builds the owner-transfer step.
func NewOwnerTransferHandler(transferService *TransferService) *OwnerTransferHandler {
	return &OwnerTransferHandler{transferService: transferService}
}

// Handle creates the OwnerTransfer row scoped to the deal's tenant.
func (h *OwnerTransferHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	if h.transferService == nil {
		return fmt.Errorf("owner transfer handler requires a TransferService")
	}
	p := in.Payload
	refMonth := time.Now().Format("2006-01")
	if _, err := h.transferService.Create(
		ctx, p.ContractID, p.OwnerID, p.PropertyID, p.TenantID, refMonth,
		p.Value, p.CommissionPct, 0, 0, nil,
		"Repasse gerado automaticamente pelo contrato",
	); err != nil {
		return fmt.Errorf("failed to create transfer: %v", err)
	}
	return nil
}
