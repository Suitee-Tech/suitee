package services

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// BrokerCommissionHandler is the broker-distribution step of the
// contract.signed pipeline. It owns the per-broker Transaction ledger
// view (always) and the Commission domain entities (SALE and RENT).
//
// Cross-company partnership financials live in CrossCompanyHandler and
// run as a separate, later step in the chain.
//
// tenantSettings is optional — when set, it is passed to
// ResolveCommissionPlan so the resulting PlanHash matches the preview
// path exactly.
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
	tenantSettings         *TenantFinancialSettingsService
}

// NewBrokerCommissionHandler builds the per-broker step. txService is
// required; commissionService, commissionRulesService and tenantSettings are
// optional and degrade to the historical behaviour when nil.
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

// WithTenantSettings injects the tenant settings service so the handler can
// pass the same defaults to ResolveCommissionPlan that the preview uses. This
// produces identical PlanHash values between preview and contract.signed.
func (h *BrokerCommissionHandler) WithTenantSettings(s *TenantFinancialSettingsService) *BrokerCommissionHandler {
	h.tenantSettings = s
	return h
}

// Handle emits per-broker commissions for the deal. Returns the typed
// BestEffortError when only the Commission-entity persistence failed,
// so the chained caller can surface it via audit without aborting.
func (h *BrokerCommissionHandler) Handle(ctx context.Context, in ContractFinancialsInput) error {
	if h.txService == nil {
		return fmt.Errorf("broker commission handler requires a TransactionService")
	}
	p := in.Payload
	rules, err := h.loadRules(ctx, p.TenantID)
	if err != nil {
		return err
	}
	settings, err := h.loadSettings(ctx, p.TenantID)
	if err != nil {
		return err
	}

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
		// FIN-COM-09: sem beneficiário real não geramos transação sintética
		// de comissão. A distribuição só é materializada quando o deal
		// informa participantes reais. O contrato foi assinado sem alocação
		// de corretores — estado válido que será resolvido posteriormente.
		plan, err := ResolveCommissionPlan(h.commissionPlanInput(in, rules, settings))
		if err != nil {
			return fmt.Errorf("resolve consolidated commission plan: %w", err)
		}
		h.storePlan(in, plan)
		audit.Record(ctx, audit.Entry{
			Action:     "commission.no_participants",
			EntityType: "Deal",
			EntityID:   p.DealID,
			Metadata: map[string]any{
				"contract_id": p.ContractID,
				"tenant_id":   p.TenantID,
				"value":       p.Value,
				"plan_hash":   plan.PlanHash,
			},
		})
		log.Printf("[INFO] contract %s signed without broker_participations — commission deferred until beneficiaries are configured (plan_hash=%s)",
			p.ContractID, plan.PlanHash)
		return nil
	}

	plan, err := ResolveCommissionPlan(h.commissionPlanInput(in, rules, settings))
	if err != nil {
		return fmt.Errorf("resolve commission plan: %w", err)
	}
	h.storePlan(in, plan)
	shares := plan.Shares
	commissionAmount := float64(plan.TotalAmountCents) / 100.0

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
		log.Printf("[WARN] broker commission shares do not sum to 100%%: got %.2f%% across %d participations. Unallocated commission: %.2f",
			auditSumPct, len(shares), commissionAmount*(1-auditSumPct/100))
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

	if err := h.emitLedgerForShares(ctx, in.EventID, p.ContractID, p.TenantID, shares, plan.PlanHash); err != nil {
		return err
	}
	if h.commissionService != nil {
		if be := h.persistCommissionEntities(ctx, in, shares, plan.PlanHash); be != nil {
			return be
		}
	}
	// FIN-COM-10: Party.SharePct representa participação societária
	// (proprietário, comprador, cônjuge), não comissão de corretagem.
	// Comissões são geradas exclusivamente via broker_participations.
	// Participações societárias são tratadas no fluxo de repasse (transfer),
	// não no fluxo de comissão.
	return nil
}

// loadRules reads the tenant snapshot once so ledger, Commission and payout all
// receive values produced from the same rules. A lookup failure aborts the
// financial chain: silently freezing a fallback plan would make preview,
// ledger and payout disagree after a transient database outage.
func (h *BrokerCommissionHandler) loadRules(ctx context.Context, tenantID string) ([]commission.Rule, error) {
	if h.commissionRulesService != nil {
		rules, err := h.commissionRulesService.Get(ctx, tenantID)
		if err != nil {
			return nil, fmt.Errorf("load commission rules for tenant %s: %w", tenantID, err)
		}
		return rules, nil
	}
	return nil, nil
}

// loadSettings reads the tenant financial settings once so the plan hash
// matches the preview path. A configured service must be authoritative;
// fallback defaults are only valid when the dependency is intentionally nil.
func (h *BrokerCommissionHandler) loadSettings(ctx context.Context, tenantID string) (*tenant_financial_settings.Settings, error) {
	if h.tenantSettings != nil {
		settings, err := h.tenantSettings.Get(ctx, tenantID)
		if err != nil {
			return nil, fmt.Errorf("load financial settings for tenant %s: %w", tenantID, err)
		}
		return settings, nil
	}
	return nil, nil
}

func (h *BrokerCommissionHandler) storePlan(in ContractFinancialsInput, plan ResolvedCommissionPlan) {
	if in.CommissionPlan != nil {
		*in.CommissionPlan = plan
	}
}

// commissionPlanInput builds the resolver input from the (already cross-company
// adjusted) payload plus the partnership context published by the cross-company
// step. Folding the owner/closing/royalty context into the input keeps the
// resulting PlanHash identical to the preview path.
func (h *BrokerCommissionHandler) commissionPlanInput(in ContractFinancialsInput, rules []commission.Rule, settings *tenant_financial_settings.Settings) CommissionPlanInput {
	p := in.Payload
	planInput := CommissionPlanInput{
		DealType:             p.Type,
		DealValue:            p.Value,
		CommissionPct:        p.CommissionPct,
		BrokerParticipations: p.BrokerParticipations,
		Rules:                rules,
		TenantSettings:       settings,
	}
	if in.CrossCompany != nil {
		planInput.CrossCompany = &CrossCompanyPlanInput{
			OwnerPercentage:   in.CrossCompany.OwnerPercentage,
			ClosingPercentage: in.CrossCompany.ClosingPercentage,
			RoyaltyPercentage: in.CrossCompany.RoyaltyPercentage,
			RoyaltyBaseMode:   in.CrossCompany.RoyaltyBaseMode,
		}
	}
	return planInput
}

// hasLegacySyntheticLedger bridges contract.signed deliveries created before
// FIN-COM-09. Those releases expanded missing participants into
// default:<role> rows. A redrive after removing synthetic beneficiaries must
// not add a consolidated fallback on top of the old rows.
func (h *BrokerCommissionHandler) hasLegacySyntheticLedger(ctx context.Context, eventID, contractID, tenantID string) (bool, error) {
	roles := []commission.Role{
		commission.RoleCaptador,
		commission.RoleCoCaptador,
		commission.RoleVisitador,
		commission.RoleAtendente,
		commission.RoleFechamento,
		commission.RoleImobiliaria,
	}
	for _, role := range roles {
		sourceEventID := events.DeriveNotificationID(
			eventID, "commission_tx", contractID, "default:"+string(role), string(role),
		)
		existing, err := h.txService.GetBySourceEventID(ctx, tenantID, sourceEventID)
		if err != nil {
			return false, err
		}
		if existing != nil {
			return true, nil
		}
	}
	return false, nil
}

// emitLedgerForShares writes one Transaction.TypeComissao row per
// broker share. Fail-fast: a missing ledger row corrupts the report.
// Shares com amount <= 0 (ex: imobiliária com 0% default) são puladas
// para não poluir a tabela financial.transactions com registros zerados.
//
// planHash links the transaction to its resolved commission plan so the
// inbox view can reconcile Transaction ↔ Commission rows unambiguously.
func (h *BrokerCommissionHandler) emitLedgerForShares(ctx context.Context, eventID, contractID, tenantID string, shares []ResolvedCommissionShare, planHash string) error {
	for _, share := range shares {
		if share.AmountCents <= 0 {
			continue
		}
		desc := fmt.Sprintf("Comissão - %s (%.1f%%)", share.Role, share.Percentage)
		tx := transaction.New(contractID, transaction.TypeComissao, desc, float64(share.AmountCents)/100.0, time.Now(), tenantID)
		tx.Category = "Comissão"
		tx.PlanHash = planHash
		tx.BrokerID = share.BrokerID
		tx.Role = string(share.Role)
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
func (h *BrokerCommissionHandler) emitFallbackLedger(ctx context.Context, eventID, contractID, tenantID string, commissionPct, commissionAmount float64, planHash string) error {
	desc := fmt.Sprintf("Comissão Total (%.1f%%)", commissionPct)
	tx := transaction.New(contractID, transaction.TypeComissao, desc, commissionAmount, time.Now(), tenantID)
	tx.Category = "Comissão"
	tx.PlanHash = planHash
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
//
// planHash links the Commission entity to its resolved plan so the
// inbox view can reconcile Transaction ↔ Commission rows unambiguously.
func (h *BrokerCommissionHandler) persistCommissionEntities(ctx context.Context, in ContractFinancialsInput, shares []ResolvedCommissionShare, planHash string) *BestEffortError {
	p := in.Payload
	var firstErr error
	for _, share := range shares {
		if share.BrokerID == "" {
			log.Printf("[WARN] SALE commission skipped (empty broker_id) for deal %s role=%s", p.DealID, share.Role)
			continue
		}
		// Pula shares com amount <= 0 (ex: imobiliária com 0% default)
		// para não criar Commission entities com valor zerado.
		if share.AmountCents <= 0 {
			continue
		}
		sourceEventID := events.DeriveNotificationID(in.EventID, "commission", p.ContractID, share.BrokerID, share.Role)
		c, err := h.commissionService.CreateWithRoleFromEvent(ctx, sourceEventID, p.DealID, share.BrokerID, p.ContractID, share.Role, share.Percentage, float64(share.AmountCents)/100.0, p.TenantID, p.OwnerID, p.CustomerID, p.PropertyID, planHash)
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
				"amount":     float64(share.AmountCents) / 100.0,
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
func (h *BrokerCommissionHandler) persistPartyCommissions(ctx context.Context, in ContractFinancialsInput, commissionAmount float64, planHash string) *BestEffortError {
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
		c, err := h.commissionService.CreateWithRoleFromEvent(ctx, sourceEventID, p.DealID, beneficiaryID, p.ContractID, role, party.SharePct, amount, p.TenantID, p.OwnerID, p.CustomerID, p.PropertyID, planHash)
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
				"contract_id":     p.ContractID,
				"deal_type":       p.Type,
				"contract_value":  p.Value,
				"commission_pct":  p.CommissionPct,
				"source_trigger":  "contract.signed",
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
