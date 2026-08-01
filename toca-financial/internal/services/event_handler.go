package services

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
)

// getString reads a string field from a map[string]interface{}; returns
// empty when the key is missing or not a string. Used by the event
// payload parsers in this file.
func getString(m map[string]interface{}, key string) string {
	if v, ok := m[key]; ok {
		if s, ok := v.(string); ok {
			return s
		}
	}
	return ""
}

// NewContractSignedEventHandler wires the contract.signed pipeline as a
// thin adapter on top of ChainedContractHandler. The chain composes
// ChargeIssuanceHandler → OwnerTransferHandler → BrokerCommissionHandler
// with a per-step failure policy (see chained_contract_handler.go).
//
// Optional dependencies (all but charge / transfer / tx services) keep
// the historical contract: when nil, the corresponding step degrades to
// the legacy behaviour documented in each sub-handler.
//
// `rentalService` and `commissionService` are optional. `crossRepo` and
// `partnerRoyaltyService` are optional cross-company hooks. When both
// are set, the broker step detects a cross-company deal and, on an
// active partnership, splits the commission per the partnership
// CommissionModel and records a franchise royalty.
//
// `saleBillingPlanService` is optional — when nil the SALE branch falls
// back to the legacy single "Parcela Inicial / Sinal" charge.
//
// `commissionRulesService` is optional — when nil the commission share
// resolution falls back to commission.DefaultPercentages.
func NewContractSignedEventHandler(pgDB *database.PostgresDB, chargeService *ChargeService, transferService *TransferService, txService *TransactionService, rentalConfigService *RentalChargeConfigService, rentalService *RentalService, commissionService *CommissionService, crossRepo CrossCompanyLookup, partnerRoyaltyService *PartnerRoyaltyService, saleBillingPlanService *SaleBillingPlanService, commissionRulesService *CommissionRulesService, tenantSettings *TenantFinancialSettingsService, payoutOrchestration *PayoutOrchestrationService) events.EventHandler {
	chain := NewChainedContractHandler(
		NewChargeIssuanceHandler(chargeService, rentalConfigService, rentalService, saleBillingPlanService).WithTenantSettings(tenantSettings),
		NewOwnerTransferHandler(transferService, tenantSettings),
		NewBrokerCommissionHandler(txService, commissionService, commissionRulesService),
		NewCrossCompanyHandler(crossRepo, txService, commissionService, partnerRoyaltyService),
	)

	return func(ctx context.Context, event events.Event) error {
		in, err := parseContractSignedEvent(event)
		if err != nil {
			return err
		}

		p := in.Payload

		// Aplica defaults do tenant quando commission_pct é 0 ou não foi
		// definido no evento. O tenantSettings.Get sempre retorna um
		// Settings populado (com DefaultCommissionPctRent/Sale) mesmo
		// quando o tenant nunca customizou.
		if p.CommissionPct == 0 && tenantSettings != nil {
			if settings, err := tenantSettings.Get(ctx, p.TenantID); err == nil {
				if isRentalDealType(p.Type) {
					p.CommissionPct = settings.DefaultCommissionPctRent
				} else {
					p.CommissionPct = settings.DefaultCommissionPctSale
				}
				log.Printf("[INFO] commission_pct auto-filled from tenant defaults for deal %s: %.1f%%",
					p.DealID, p.CommissionPct)
			}
		}

		// Business Rules Validations - Return Early
		if p.Value <= 0 {
			return fmt.Errorf("invalid contract value: must be greater than 0")
		}
		if p.CommissionPct < 0 || p.CommissionPct > 100 {
			return fmt.Errorf("invalid commission percentage: must be between 0 and 100")
		}
		if p.CustomerID == "" || p.OwnerID == "" {
			return fmt.Errorf("invalid contract parties: customer and owner are required")
		}
		if p.DealID == "" || p.ContractID == "" {
			return fmt.Errorf("invalid contract payload: deal_id and contract_id are required")
		}

		log.Printf("[AUDIT] Generating financials for contract %s (type: %s, value: %.2f, commission: %.1f%%, tenant_id: %s)\n",
			p.ContractID, p.Type, p.Value, p.CommissionPct, p.TenantID)

		// pgDB is currently only used to reach this branch — the PG
		// pilot intentionally short-circuits to the same path. Keep the
		// reference so the wiring in main.go doesn't need to change.
		_ = pgDB

		if err := chain.Handle(ctx, in); err != nil {
			return err
		}
		// Provisiona o payout_order de comissão na assinatura (modelo
		// manual). Best-effort: a falha não aborta o contract.signed —
		// comissão/repasse já foram provisionados pela chain.
		if payoutOrchestration != nil {
			if err := payoutOrchestration.OnContractSigned(ctx, in); err != nil {
				log.Printf("[WARN] payout provisioning failed for contract %s: %v", p.ContractID, err)
			}
		}
		return nil
	}
}

// parseContractSignedEvent turns the raw events.Event payload into the
// resolved ContractFinancialsInput consumed by the chained handler.
// Date parsing falls back to the legacy defaults documented in the
// previous executeContractLogic implementation.
func parseContractSignedEvent(event events.Event) (ContractFinancialsInput, error) {
	payloadMap, ok := event.Payload().(map[string]interface{})
	if !ok {
		return ContractFinancialsInput{}, fmt.Errorf("invalid payload type: %T", event.Payload())
	}

	value := 0.0
	if v, ok := payloadMap["value"].(float64); ok {
		value = v
	}
	commissionPct := 0.0
	if c, ok := payloadMap["commission_pct"].(float64); ok {
		commissionPct = c
	}

	dealType := getString(payloadMap, "type")

	// CommissionPct == 0 means the deal has no commission configured.
	// This is a silent data-quality issue — subsequent commission steps
	// produce zero-amount transactions and entities. The warning surfaces
	// it in logs so operators can identify deals with missing commission
	// configuration from the admin dashboard.
	if commissionPct == 0 {
		log.Printf("[WARN] commission_pct is 0 for contract_signed event (deal=%s, contract=%s): no commission will be calculated",
			getString(payloadMap, "deal_id"), getString(payloadMap, "contract_id"))
	}

	startDate, err := parseEventTime(payloadMap, "start_date")
	if err != nil {
		startDate = time.Now()
	}
	endDate, err := parseEventTime(payloadMap, "end_date")
	if err != nil {
		if isRentalDealType(dealType) {
			endDate = startDate.AddDate(0, 30, 0)
		} else {
			endDate = startDate.AddDate(1, 0, 0)
		}
	}
	if endDate.Before(startDate) {
		if isRentalDealType(dealType) {
			endDate = startDate.AddDate(0, 30, 0)
		} else {
			endDate = startDate
		}
	}

	payload := &contracts.ContractSignedEventPayload{
		DealID:        getString(payloadMap, "deal_id"),
		ContractID:    getString(payloadMap, "contract_id"),
		TenantID:      getString(payloadMap, "tenant_id"),
		Value:         value,
		CommissionPct: commissionPct,
		Type:          dealType,
		CustomerID:    getString(payloadMap, "customer_id"),
		OwnerID:       getString(payloadMap, "owner_id"),
		PropertyID:    getString(payloadMap, "property_id"),
		StartDate:     startDate.Format(time.RFC3339),
		EndDate:       endDate.Format(time.RFC3339),
	}

	if bpsRaw, ok := payloadMap["broker_participations"].([]interface{}); ok && len(bpsRaw) > 0 {
		for _, bpRaw := range bpsRaw {
			if bpMap, ok := bpRaw.(map[string]interface{}); ok {
				bp := contracts.BrokerParticipation{}
				if v, ok := bpMap["broker_id"].(string); ok {
					bp.BrokerID = v
				}
				if v, ok := bpMap["role"].(string); ok {
					bp.Role = v
				}
				if v, ok := bpMap["percentage"].(float64); ok {
					bp.Percentage = v
				}
				payload.BrokerParticipations = append(payload.BrokerParticipations, bp)
			}
		}
	}

	// Parties do contrato (comprador, proprietário, cônjuge, etc.)
	// Cada parte pode ter SharePct > 0 — neste caso, a parte é
	// beneficiária de uma fatia da comissão além dos brokers.
	if partiesRaw, ok := payloadMap["parties"].([]interface{}); ok && len(partiesRaw) > 0 {
		for _, pRaw := range partiesRaw {
			if pMap, ok := pRaw.(map[string]interface{}); ok {
				pp := contracts.PartyPayload{}
				if v, ok := pMap["party_id"].(string); ok {
					pp.PartyID = v
				}
				if v, ok := pMap["lead_id"].(string); ok {
					pp.LeadID = v
				}
				if v, ok := pMap["account_id"].(string); ok {
					pp.AccountID = v
				}
				if v, ok := pMap["email"].(string); ok {
					pp.Email = v
				}
				if v, ok := pMap["role"].(string); ok {
					pp.Role = v
				}
				if v, ok := pMap["is_primary"].(bool); ok {
					pp.IsPrimary = v
				}
				if v, ok := pMap["share_pct"].(float64); ok {
					pp.SharePct = v
				}
				payload.Parties = append(payload.Parties, pp)
			}
		}
	}

	return ContractFinancialsInput{
		EventID:      event.EventID(),
		Payload:      payload,
		StartDate:    startDate,
		EndDate:      endDate,
		CrossCompany: &CrossCompanySettlement{},
	}, nil
}

// CrossCompanyLookup is the subset of repository.CrossTenantRepository
// the contract.signed pipeline needs to resolve cross-company deals.
// Declared as an interface so tests can pass a fake; the production
// implementation is repository.CrossTenantRepository.
type CrossCompanyLookup interface {
	PropertyOwnerTenant(ctx context.Context, propertyID string) (string, error)
	ActivePartnershipBetween(ctx context.Context, companyA, companyB string) (*repository.PartnershipFinancials, error)
}

// royaltyBaseAmount resolves the amount the royalty percentage is applied to.
//   - "revenue" → deal value (bruto da venda/locação)
//   - "gross_commission" → total da comissão antes de deductions
//   - "net_commission" → total da comissão menos a soma das deductions
//     registradas nas Commissions do deal. Quando não há deductions ainda
//     registradas (caminho normal no momento do contract.signed), net ==
//     gross — sem regressão vs. comportamento anterior.
func royaltyBaseAmount(base string, dealValue, commissionAmount, totalDeductions float64) float64 {
	switch base {
	case "revenue":
		return dealValue
	case "net_commission":
		net := commissionAmount - totalDeductions
		if net < 0 {
			net = 0
		}
		return net
	case "gross_commission":
		return commissionAmount
	default:
		return commissionAmount
	}
}

// brokerCommissionShare carries the resolved (Percentage, Amount) tuple
// per broker so the Transaction-ledger loop and the Commission-entity
// loop agree on the numbers.
type brokerCommissionShare struct {
	BrokerID   string
	Role       string
	Percentage float64
	Amount     float64
}

// resolveBrokerCommissionShares maps the event payload's
// BrokerParticipations into a slice of fully-resolved shares. When the
// payload omits or zeroes the percentage for a role, `rules` (per-tenant
// overrides) is consulted before the fallback to
// commission.DefaultPercentages — commission.PercentageFor encapsulates
// the override → default → 0 chain.
//
// Sum validation (issue #420): the resolved percentages must total
// 100% (±0.02 tolerance for floating-point rounding). If they don't,
// a log warning is emitted and audit is recorded so operators can
// identify the affected commission distribution from the admin dashboard.
// The function still returns the resolved shares — callers (ledger
// writes, Commission entities) can still commit them, but the audit
// record surfaces the discrepancy for ops to correct manually.
func resolveBrokerCommissionShares(bps []contracts.BrokerParticipation, totalCommission float64, rules []commission.Rule) []brokerCommissionShare {
	out := make([]brokerCommissionShare, 0, len(bps))
	var sumPct float64
	for _, bp := range bps {
		pct := bp.Percentage
		if pct == 0 {
			pct = commission.PercentageFor(rules, commission.Role(strings.ToLower(strings.TrimSpace(bp.Role))))
		}
		sumPct += pct
		out = append(out, brokerCommissionShare{
			BrokerID:   bp.BrokerID,
			Role:       bp.Role,
			Percentage: pct,
			Amount:     totalCommission * (pct / 100),
		})
	}

	if len(out) > 0 && (sumPct < 100-0.02 || sumPct > 100+0.02) {
		log.Printf("[WARN] broker commission shares do not sum to 100%%: got %.2f%% across %d participations. Unallocated commission: %.2f",
			sumPct, len(out), totalCommission*(1-sumPct/100))
	}

	return out
}

// BrokerCommissionShare é a versão exportada de brokerCommissionShare
// — consumida pelo FinancialPreviewService para projetar comissões
// sem duplicar a resolução de percentage chain (override → default).
type BrokerCommissionShare struct {
	BrokerID   string
	Role       string
	Percentage float64
	Amount     float64
}

// ResolveBrokerCommissionShares é a versão exportada de
// resolveBrokerCommissionShares — delega para a função privada e
// converte o resultado para o tipo público. Mesmo resultado, mesmas
// regras de override/default; sem efeito colateral. Vide
// FinancialPreviewService.appendCommissionPreview.
func ResolveBrokerCommissionShares(bps []contracts.BrokerParticipation, totalCommission float64, rules []commission.Rule) []BrokerCommissionShare {
	shares := resolveBrokerCommissionShares(bps, totalCommission, rules)
	out := make([]BrokerCommissionShare, len(shares))
	for i, s := range shares {
		out[i] = BrokerCommissionShare{
			BrokerID:   s.BrokerID,
			Role:       s.Role,
			Percentage: s.Percentage,
			Amount:     s.Amount,
		}
	}
	return out
}

// isSaleDealType accepts both English ("SALE") and Portuguese ("venda")
// variants emitted by upstream services.
func isSaleDealType(t string) bool {
	v := strings.TrimSpace(strings.ToLower(t))
	return v == "sale" || v == "venda"
}

func isRentalDealType(t string) bool {
	v := strings.TrimSpace(strings.ToLower(t))
	return v == "rent" || v == "rental" || v == "locacao" || v == "locação"
}

func parseEventTime(m map[string]interface{}, key string) (time.Time, error) {
	if v, ok := m[key]; ok {
		switch t := v.(type) {
		case string:
			if t == "" {
				return time.Time{}, fmt.Errorf("empty date")
			}
			if parsed, err := time.Parse(time.RFC3339, t); err == nil {
				return parsed, nil
			}
			if parsed, err := time.Parse("2006-01-02", t); err == nil {
				return parsed, nil
			}
			return time.Time{}, fmt.Errorf("invalid date format")
		case time.Time:
			return t, nil
		}
	}
	return time.Time{}, fmt.Errorf("missing date")
}

func defaultFirstChargeDate(startDate time.Time, defaultDueDay int) time.Time {
	loc := startDate.Location()
	dueThisMonth := time.Date(startDate.Year(), startDate.Month(), min(defaultDueDay, daysInMonth(startDate.Year(), startDate.Month(), loc)), 0, 0, 0, 0, loc)
	if startDate.Day() <= dueThisMonth.Day() {
		return dueThisMonth
	}
	next := startDate.AddDate(0, 1, 0)
	return time.Date(next.Year(), next.Month(), min(defaultDueDay, daysInMonth(next.Year(), next.Month(), loc)), 0, 0, 0, 0, loc)
}

func daysInMonth(year int, month time.Month, loc *time.Location) int {
	return time.Date(year, month+1, 0, 0, 0, 0, 0, loc).Day()
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func NewDealEventHandler(commService *CommissionService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		// Payload is expected to be map[string]interface{} from JSON unmarshal
		payload, ok := event.Payload().(map[string]interface{})
		if !ok {
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		dealID, _ := payload["deal_id"].(string)
		brokerID, _ := payload["broker_id"].(string)
		value, _ := payload["value"].(float64)
		tenantID, _ := payload["tenant_id"].(string)

		if dealID == "" || brokerID == "" {
			return nil
		}

		// Default rule: 6% of deal value
		commissionAmount := value * 0.06

		fmt.Printf("Generating commission for deal %s: %.2f\n", dealID, commissionAmount)

		_, err := commService.Create(ctx, dealID, brokerID, commissionAmount, tenantID)
		return err
	}
}

// NewInvoicePaidEventHandler reacts to a charge.paid / invoice.paid event.
// Commission settlement is intentionally NOT tied to a customer charge:
// commissions are obligations created at contract.signed and are settled
// only through their own payout/commission workflow.
func NewInvoicePaidEventHandler(commService *CommissionService, payoutOrchestration *PayoutOrchestrationService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payloadMap, ok := event.Payload().(map[string]interface{})
		if !ok {
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		tenantID := getString(payloadMap, "tenant_id")
		referenceID := getString(payloadMap, "reference_id")
		chargeID := getString(payloadMap, "charge_id")
		if chargeID == "" {
			chargeID = getString(payloadMap, "invoice_id")
		}
		if tenantID == "" {
			return nil
		}

		_ = commService
		_ = referenceID

		if payoutOrchestration != nil && chargeID != "" {
			if err := payoutOrchestration.OnChargePaid(ctx, tenantID, chargeID); err != nil {
				log.Printf("[WARN] payout orchestration failed for charge %s: %v", chargeID, err)
			}
		}
		return nil
	}
}
