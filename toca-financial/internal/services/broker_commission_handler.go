package services

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// BrokerCommissionHandler is the broker-distribution step of the
// contract.signed pipeline. It owns the per-broker Transaction ledger
// view (always) and the Commission domain entities (SALE only).
//
// Cross-company partnership financials live in CrossCompanyHandler and
// run as a separate, later step in the chain.
//
// Fail-fast vs best-effort policy:
//   - Transaction ledger writes are fail-fast. The dinheiro precisa
//     estar reconciliado para o relatório financeiro fechar.
//   - Commission entity persistence is best-effort (wrapped
//     BestEffortError). The ledger row is already in, and the missing
//     entity can be backfilled via the CLI tool driven by the admin/
//     payments workflow.
type BrokerCommissionHandler struct {
	txService              *TransactionService
	commissionService      *CommissionService
	commissionRulesService *CommissionRulesService
}

// NewBrokerCommissionHandler builds the per-broker step. txService is
// required; commissionService and commissionRulesService are optional
// and degrade to the historical behaviour when nil.
func NewBrokerCommissionHandler(
	txService *TransactionService,
	commissionService *CommissionService,
	commissionRulesService *CommissionRulesService,
) *BrokerCommissionHandler {
	return &BrokerCommissionHandler{
		txService:              txService,
		commissionService:      commissionService,
		commissionRulesService: commissionRulesService,
	}
}

// Handle emits per-broker commissions for the deal. Returns the typed
// BestEffortError when only the Commission-entity persistence failed,
// so the chained caller can surface it via audit without aborting.
func (h *BrokerCommissionHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	if h.txService == nil {
		return fmt.Errorf("broker commission handler requires a TransactionService")
	}
	p := in.Payload
	commissionAmount := p.Value * (p.CommissionPct / 100)
	isSale := isSaleDealType(p.Type)

	if len(p.BrokerParticipations) == 0 {
		if err := h.emitFallbackLedger(ctx, in.EventID, p.ContractID, p.TenantID, p.CommissionPct, commissionAmount); err != nil {
			return err
		}
		if isSale && h.commissionService != nil {
			log.Printf("[WARN] SALE contract %s has no broker_participations — Commission entities NOT created. Open them manually if applicable.", p.ContractID)
		}
		return nil
	}

	shares := h.resolveShares(ctx, in, commissionAmount)
	if err := h.emitLedgerForShares(ctx, in.EventID, p.ContractID, p.TenantID, shares); err != nil {
		return err
	}
	if isSale && h.commissionService != nil {
		if be := h.persistCommissionEntities(ctx, in, shares); be != nil {
			return be
		}
	}
	return nil
}

// resolveShares looks up tenant-specific commission rules so omitted
// percentages fall back to the per-role default. Errors hitting the
// rules repo degrade to package defaults (matches the legacy behaviour)
// and surface via log so ops sabe que o tenant rodou com defaults
// globais.
func (h *BrokerCommissionHandler) resolveShares(ctx context.Context, in ContractFinancialsInput, commissionAmount float64) []brokerCommissionShare {
	var rules []commission.Rule
	if h.commissionRulesService != nil {
		if r, err := h.commissionRulesService.Get(ctx, in.Payload.TenantID); err == nil {
			rules = r
		} else {
			log.Printf("[WARN] commission rules lookup failed for tenant %s: %v (falling back to defaults)", in.Payload.TenantID, err)
		}
	}
	return resolveBrokerCommissionShares(in.Payload.BrokerParticipations, commissionAmount, rules)
}

// emitLedgerForShares writes one Transaction.TypeComissao row per
// broker share. Fail-fast: a missing ledger row corrupts the report.
func (h *BrokerCommissionHandler) emitLedgerForShares(ctx context.Context, eventID, contractID, tenantID string, shares []brokerCommissionShare) error {
	for _, share := range shares {
		desc := fmt.Sprintf("Comissão - %s (%.1f%%)", share.Role, share.Percentage)
		tx := transaction.New(contractID, transaction.TypeComissao, desc, share.Amount, time.Now(), tenantID)
		tx.Category = "Comissão"
		sourceEventID := events.DeriveNotificationID(eventID, "commission_tx", contractID, share.BrokerID, share.Role)
		if err := h.txService.CreateWithSourceEventID(ctx, sourceEventID, tx); err != nil {
			return fmt.Errorf("failed to create commission tx for broker %s: %v", share.BrokerID, err)
		}
	}
	return nil
}

// emitFallbackLedger writes the catch-all "Comissão Total" Transaction
// when the payload omits broker_participations. No Commission entity is
// created (no broker_id to attach a status to).
func (h *BrokerCommissionHandler) emitFallbackLedger(ctx context.Context, eventID, contractID, tenantID string, commissionPct, commissionAmount float64) error {
	desc := fmt.Sprintf("Comissão Total (%.1f%%)", commissionPct)
	tx := transaction.New(contractID, transaction.TypeComissao, desc, commissionAmount, time.Now(), tenantID)
	tx.Category = "Comissão"
	sourceEventID := events.DeriveNotificationID(eventID, "commission_tx", contractID, "fallback")
	if err := h.txService.CreateWithSourceEventID(ctx, sourceEventID, tx); err != nil {
		return fmt.Errorf("failed to create fallback commission tx: %v", err)
	}
	return nil
}

// persistCommissionEntities writes one Commission domain entity per
// broker share for SALE deals. Best-effort: the Transaction ledger row
// is already in, so a missing Commission entity is reparable via the
// CLI backfill. Returns BestEffortError with the first failure to
// bubble up to audit.
func (h *BrokerCommissionHandler) persistCommissionEntities(ctx context.Context, in ContractFinancialsInput, shares []brokerCommissionShare) *BestEffortError {
	p := in.Payload
	var firstErr error
	for _, share := range shares {
		if share.BrokerID == "" {
			log.Printf("[WARN] SALE commission skipped (empty broker_id) for deal %s role=%s", p.DealID, share.Role)
			continue
		}
		sourceEventID := events.DeriveNotificationID(in.EventID, "commission", p.ContractID, share.BrokerID, share.Role)
		c, err := h.commissionService.CreateWithRoleFromEvent(ctx, sourceEventID, p.DealID, share.BrokerID, p.ContractID, share.Role, share.Percentage, share.Amount, p.TenantID)
		if err != nil {
			log.Printf("[WARN] failed to persist Commission for broker %s deal %s: %v", share.BrokerID, p.DealID, err)
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		audit.Record(ctx, audit.Entry{
			Action:     "commission.created",
			EntityType: "Commission",
			EntityID:   c.ID,
			After: map[string]any{
				"deal_id":    p.DealID,
				"broker_id":  share.BrokerID,
				"role":       share.Role,
				"percentage": share.Percentage,
				"amount":     share.Amount,
				"status":     string(c.Status),
			},
			Metadata: map[string]any{
				"contract_id":    p.ContractID,
				"deal_type":      p.Type,
				"contract_value": p.Value,
				"commission_pct": p.CommissionPct,
				"source_trigger": "contract.signed",
				"tenant_id":      p.TenantID,
			},
		})
	}
	if firstErr != nil {
		return &BestEffortError{Phase: "commission_entity", Err: firstErr}
	}
	return nil
}
