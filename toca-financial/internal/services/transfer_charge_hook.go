package services

import (
	"context"
	"log/slog"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// TransferChargeHook implementa chargeTransferHook (definido em
// charge_service.go) e é chamado por ChargeService.MarkPaid sempre que
// uma charge transita para PAID. Cria 1 OwnerTransfer mensal
// idempotente em (tenant, contract, reference_month) reutilizando o
// TransferService.EnsureMonthlyForChargePaid.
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
// logados mas não retornados — o caller (ChargeService.MarkPaid) já
// gravou o status; o repasse mensal é um side-effect best-effort
// reparável via CLI/dashboard.
//
// Aceita RENT e SALE — em ambos os casos o repasse é gerado com o
// PaidAmount da charge (parcial ou total). Para SALE sem reference_month,
// o EnsureMonthlyForChargePaid rejeita internamente e o erro é logado.
func (h *TransferChargeHook) EnsureMonthlyForChargePaid(ctx context.Context, c *charge.Charge) error {
	if h.transferService == nil || c == nil {
		return nil
	}
	// Accept RENT and SALE — both generate monthly owner transfers.
	// Other types (MAINTENANCE, etc.) are silently skipped.
	if c.Type != charge.TypeRent && c.Type != charge.TypeSale {
		return nil
	}
	var adminFeePct float64
	if h.tenantSettings != nil {
		if ts, err := h.tenantSettings.Get(ctx, c.TenantID); err == nil && ts != nil {
			adminFeePct = ts.AdminFeePct
		}
	}
	if _, _, err := h.transferService.EnsureMonthlyForChargePaid(ctx, c, adminFeePct); err != nil {
		slog.Warn("transfer hook: failed to ensure monthly transfer", "charge_id", c.ID, "contract_id", c.ContractID, "reference_month", c.ReferenceMonth, "error", err)
		return err
	}
	return nil
}
