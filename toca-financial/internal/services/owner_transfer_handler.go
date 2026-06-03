package services

import (
	"context"
	"fmt"
)

// OwnerTransferHandler é o passo de repasse da pipeline contract.signed.
//
// No modelo manual de provisionamento (sem cobrança, sem gateway) o
// repasse ao proprietário é PROVISIONADO na assinatura: a imobiliária
// registra o que deve repassar (status PENDING) e liquida manualmente
// via /transfers/:id/approve + /process. O `gross` vem do valor do
// aluguel do contrato e o `adminFeePct` do tenant_financial_settings
// (default 0 quando não configurado — a UI alerta o operador).
//
// Idempotente por (tenant, contract, reference_month). Aqui provisiona o
// mês de referência inicial (mês de início do contrato); a recorrência
// mês-a-mês é follow-up.
type OwnerTransferHandler struct {
	transferService *TransferService
	tenantSettings  *TenantFinancialSettingsService
}

// NewOwnerTransferHandler builds the owner-transfer step.
func NewOwnerTransferHandler(transferService *TransferService, tenantSettings *TenantFinancialSettingsService) *OwnerTransferHandler {
	return &OwnerTransferHandler{transferService: transferService, tenantSettings: tenantSettings}
}

// Handle provisiona o OwnerTransfer (repasse) para deals RENT. SALE não
// gera repasse ao proprietário. Best-effort: uma falha aqui não aborta a
// chain (comissão/payout ainda são provisionados) — é roteada a audit.
func (h *OwnerTransferHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	if h.transferService == nil {
		return nil
	}
	p := in.Payload
	if !isRentalDealType(p.Type) {
		return nil
	}
	if p.OwnerID == "" {
		return nil
	}
	gross := p.Value
	if gross <= 0 {
		return nil
	}
	var adminFeePct float64
	if h.tenantSettings != nil {
		if ts, err := h.tenantSettings.Get(ctx, p.TenantID); err == nil && ts != nil {
			adminFeePct = ts.AdminFeePct
		}
	}
	referenceMonth := in.StartDate.Format("2006-01")
	notes := fmt.Sprintf("Repasse provisionado na assinatura do contrato %s", p.ContractID)
	if _, err := h.transferService.CreateIdempotent(ctx, p.ContractID, p.OwnerID, p.PropertyID, p.TenantID, referenceMonth, gross, adminFeePct, 0, 0, nil, notes); err != nil {
		return &BestEffortError{Phase: "owner_transfer", Err: err}
	}
	return nil
}
