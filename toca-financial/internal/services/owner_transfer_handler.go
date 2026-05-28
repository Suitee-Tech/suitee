package services

import (
	"context"
)

// OwnerTransferHandler é o segundo passo da pipeline contract.signed.
//
// FASE D — Histórico vs comportamento atual:
//   - HISTÓRICO: criava 1 OwnerTransfer monolítico no contract.signed
//     usando p.CommissionPct como admin_fee_pct (bug semântico: misturava
//     comissão de broker com taxa de administração da imobiliária).
//   - ATUAL: o Transfer agora é gerado **por charge paga** via
//     TransferChargeHook.EnsureMonthlyForChargePaid, idempotente por
//     (tenant, contract, reference_month) e aplicando AdminFeePct do
//     tenant_financial_settings (default 10%). Vide
//     transfer_charge_hook.go + charge_service.MarkPaid.
//
// O handler é mantido na chain (assinatura compatível com
// NewChainedContractHandler) mas é um no-op: a issuance da charge é
// suficiente para que o Transfer seja gerado quando o operador marcar
// pagamento. transferService é preservado no struct para que callers
// existentes (rota / wiring) não quebrem.
type OwnerTransferHandler struct {
	transferService *TransferService
}

// NewOwnerTransferHandler builds the owner-transfer step.
func NewOwnerTransferHandler(transferService *TransferService) *OwnerTransferHandler {
	return &OwnerTransferHandler{transferService: transferService}
}

// Handle é no-op desde a FASE D. Preserva a interface da chain para
// compatibilidade — Transfer agora vem do ChargeService.MarkPaid →
// TransferChargeHook.
func (h *OwnerTransferHandler) Handle(_ context.Context, _ ContractFinancialsInput) error {
	return nil
}
