package services

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// BrokerCommissionHandler is the broker-distribution step of the
// contract.signed pipeline. It owns the per-broker Transaction ledger
// view (always) and the Commission domain entities (SALE and RENT).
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

	// Audit: CommissionPct == 0 is a data-quality issue. The contract was
	// signed but no commission percentage was defined — this means zero
	// commission is distributed to brokers. The audit entry surfaces the
	// gap without blocking the pipeline.
	if p.CommissionPct == 0 {
		audit.Record(ctx, audit.Entry{
			Action:     "commission.zero_pct",
			EntityType: "Deal",
			EntityID:   p.DealID,
			Metadata: map[string]any{
				"contract_id": p.ContractID,
				"tenant_id":   p.TenantID,
				"value":       p.Value,
			},
		})
	}

	if len(p.BrokerParticipations) == 0 {
		// Auto-gera participations a partir das regras de comissão do
		// tenant (commission_rules) quando o deal não tem
		// broker_participations explícitas. Isso ativa a distribuição
		// automática por role (captador=30%, fechamento=50%, etc.)
		// usando broker_id sintético "default:<role>" que pode ser
		// posteriormente substituído pelo admin no painel de comissões.
		if h.commissionRulesService != nil && p.CommissionPct > 0 {
			if rules, err := h.commissionRulesService.Get(ctx, p.TenantID); err == nil {
				for _, rule := range rules {
					if rule.DefaultPercentage > 0 {
						p.BrokerParticipations = append(p.BrokerParticipations, contracts.BrokerParticipation{
							BrokerID:   "default:" + string(rule.Role),
							Role:       string(rule.Role),
							Percentage: rule.DefaultPercentage,
						})
					}
				}
				if len(p.BrokerParticipations) > 0 {
					log.Printf("[INFO] auto-generated %d broker participations from tenant commission rules for deal %s",
						len(p.BrokerParticipations), p.DealID)
				}
			}
		}

		// Se ainda não há participations após tentar auto-gerar, cai no
		// fallback legado de "Comissão Total" com broker_id sintético.
		if len(p.BrokerParticipations) == 0 {
			if err := h.emitFallbackLedger(ctx, in.EventID, p.ContractID, p.TenantID, p.CommissionPct, commissionAmount); err != nil {
				return err
			}
			if h.commissionService != nil {
				// Cria Commission entity de fallback para que a comissão
				// apareça no painel Financeiro > Comissões, mesmo sem
				// broker_participations explícitas no deal. O broker_id
				// sintético "fallback:<contract_id>" evita colisão com
				// broker IDs reais.
				fallbackBrokerID := "fallback:" + p.ContractID
				sourceEventID := events.DeriveNotificationID(in.EventID, "commission", p.ContractID, fallbackBrokerID, "total")
				if _, err := h.commissionService.CreateWithRoleFromEvent(ctx, sourceEventID, p.DealID, fallbackBrokerID, p.ContractID, "total", p.CommissionPct, commissionAmount, p.TenantID, p.OwnerID, p.CustomerID, p.PropertyID); err != nil {
					log.Printf("[WARN] failed to persist fallback Commission for contract %s: %v", p.ContractID, err)
				}
			}
			return nil
		}
	}

	shares := h.resolveShares(ctx, in, commissionAmount)

	// Audit: resolved percentages must sum to ~100%. Mismatches can occur
	// when operator sets explicit percentages that don't close or when
	// a tenant has incomplete override rules. The audit entry allows ops
	// to identify and backfill the discrepancy without blocking the
	// contract.signed pipeline.
	var auditSumPct float64
	for _, sh := range shares {
		auditSumPct += sh.Percentage
	}
	if len(shares) > 0 && (auditSumPct < 100-0.02 || auditSumPct > 100+0.02) {
		audit.Record(ctx, audit.Entry{
			Action:     "commission.split_mismatch",
			EntityType: "Deal",
			EntityID:   p.DealID,
			Metadata: map[string]any{
				"contract_id":       p.ContractID,
				"tenant_id":         p.TenantID,
				"sum_pct":           auditSumPct,
				"commission_pct":    p.CommissionPct,
				"commission_amount": commissionAmount,
				"unallocated":       commissionAmount * (1 - auditSumPct/100),
			},
		})
	}

	if err := h.emitLedgerForShares(ctx, in.EventID, p.ContractID, p.TenantID, shares); err != nil {
		return err
	}
	if h.commissionService != nil {
		if be := h.persistCommissionEntities(ctx, in, shares); be != nil {
			return be
		}
		// Cria commissions para partes beneficiárias (SharePct > 0)
		// — proprietário, comprador, ou cônjuge que recebem fatia da
		// comissão além dos brokers.
		if be := h.persistPartyCommissions(ctx, in, commissionAmount); be != nil {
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
// Shares com amount <= 0 (ex: imobiliária com 0% default) são puladas
// para não poluir a tabela financial.transactions com registros zerados.
func (h *BrokerCommissionHandler) emitLedgerForShares(ctx context.Context, eventID, contractID, tenantID string, shares []brokerCommissionShare) error {
	for _, share := range shares {
		if share.Amount <= 0 {
			continue
		}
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
		// Pula shares com amount <= 0 (ex: imobiliária com 0% default)
		// para não criar Commission entities com valor zerado.
		if share.Amount <= 0 {
			continue
		}
		sourceEventID := events.DeriveNotificationID(in.EventID, "commission", p.ContractID, share.BrokerID, share.Role)
		c, err := h.commissionService.CreateWithRoleFromEvent(ctx, sourceEventID, p.DealID, share.BrokerID, p.ContractID, share.Role, share.Percentage, share.Amount, p.TenantID, p.OwnerID, p.CustomerID, p.PropertyID)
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

// persistPartyCommissions creates Commission domain entities for contract
// parties (buyer, owner, spouse) that carry a SharePct > 0 — i.e., the
// party is entitled to a slice of the commission beyond what the brokers
// receive. Uses AccountID as the beneficiary identifier (BrokerID field)
// since parties don't have a broker_id. Best-effort: ledger is separate,
// entities can be backfilled by ops.
func (h *BrokerCommissionHandler) persistPartyCommissions(ctx context.Context, in ContractFinancialsInput, commissionAmount float64) *BestEffortError {
	p := in.Payload
	if len(p.Parties) == 0 {
		return nil
	}

	var firstErr error
	for _, party := range p.Parties {
		if party.SharePct <= 0 {
			continue
		}
		// Usa AccountID (ou PartyID como fallback) como identificador
		// da parte beneficiária.
		beneficiaryID := party.AccountID
		if beneficiaryID == "" {
			beneficiaryID = party.PartyID
		}
		if beneficiaryID == "" {
			log.Printf("[WARN] party commission skipped (empty id) for deal %s role=%s share_pct=%.1f", p.DealID, party.Role, party.SharePct)
			continue
		}

		role := strings.ToLower(party.Role)
		amount := commissionAmount * (party.SharePct / 100)

		sourceEventID := events.DeriveNotificationID(in.EventID, "commission_party", p.ContractID, beneficiaryID, role)
		c, err := h.commissionService.CreateWithRoleFromEvent(ctx, sourceEventID, p.DealID, beneficiaryID, p.ContractID, role, party.SharePct, amount, p.TenantID, p.OwnerID, p.CustomerID, p.PropertyID)
		if err != nil {
			log.Printf("[WARN] failed to persist party Commission for %s deal %s role=%s share=%.1f%%: %v", beneficiaryID, p.DealID, role, party.SharePct, err)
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
				"party_id":   party.PartyID,
				"account_id": party.AccountID,
				"role":       role,
				"percentage": party.SharePct,
				"amount":     amount,
				"status":     string(c.Status),
			},
			Metadata: map[string]any{
				"contract_id":    p.ContractID,
				"deal_type":      p.Type,
				"contract_value": p.Value,
				"commission_pct": p.CommissionPct,
				"source_trigger": "contract.signed",
				"commission_type": "party_share",
				"tenant_id":       p.TenantID,
			},
		})
	}

	if firstErr != nil {
		return &BestEffortError{Phase: "party_commission_entity", Err: firstErr}
	}
	return nil
}
