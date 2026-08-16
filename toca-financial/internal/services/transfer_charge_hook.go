package services

import (
	"context"
	"log/slog"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// TransferChargeHook implementa chargeTransferHook (definido em
// charge_service.go) e é chamado por ChargeService.MarkPaid sempre que
// uma charge transita para PAID. Cria 1 OwnerTransfer por charge,
// idempotente em (tenant, source_charge_id), reutilizando o
// TransferService.EnsureMonthlyForChargePaid. Isso mantém parcelas SALE
// distintas mesmo quando vencem no mesmo reference_month.
//
// Aplicado para charges RENT e SALE — operador paga, repasse mensal
// é gerado automaticamente, fechando o ciclo end-to-end sem precisar
// de webhook do gateway.
//
// AdminFeePct vem do tenant_financial_settings.AdminFeePct (default
// 10%). Sem tenantSettings wired, cai para 0 (sem desconto) — a UI
// mostra warning quando esse é o caso para que operador configure.
type TransferChargeHook struct {
	transferService *TransferService
	tenantSettings  *TenantFinancialSettingsService
}

func NewTransferChargeHook(ts *TransferService, settings *TenantFinancialSettingsService) *TransferChargeHook {
	return &TransferChargeHook{transferService: ts, tenantSettings: settings}
}

// EnsureMonthlyForChargePaid resolve adminFeePct via tenant settings,
// delegando a criação/idempotência para o TransferService. Erros são
// logados e retornados; no caminho produtivo, ChargeService.MarkPaid mantém
// charge, repasse e downstream dentro da mesma transação.
//
// Aceita RENT e SALE, mas somente depois de a charge estar integralmente
// PAID. Para SALE sem reference_month, o EnsureMonthlyForChargePaid rejeita.
func (h *TransferChargeHook) EnsureMonthlyForChargePaid(ctx context.Context, c *charge.Charge) error {
	if h.transferService == nil || c == nil {
		return nil
	}
	if c.Status != charge.StatusPaid || c.PaidAmount == nil || c.PaidAmount.Cents() != c.TotalAmount.Cents() {
		return nil
	}
	// Accept RENT and SALE — both generate monthly owner transfers.
	// Other types (MAINTENANCE, etc.) are silently skipped.
	if c.Type != charge.TypeRent && c.Type != charge.TypeSale {
		return nil
	}
	var adminFeePct float64
	if h.tenantSettings != nil {
		ts, err := h.tenantSettings.Get(ctx, c.TenantID)
		if err != nil {
			return err
		}
		if ts != nil {
			adminFeePct = ts.AdminFeePct
		}
	}
	if _, _, err := h.transferService.EnsureMonthlyForChargePaid(ctx, c, adminFeePct); err != nil {
		slog.Warn("transfer hook: failed to ensure monthly transfer", "charge_id", c.ID, "contract_id", c.ContractID, "reference_month", c.ReferenceMonth, "error", err)
		return err
	}
	return nil
}
