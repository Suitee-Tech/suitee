package service

import (
	"context"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
	"github.com/oginoino/toca/toca-financial/internal/repository"
)

// DealConvertedEvent mirrors the event published by deal service
// ContractSignedEvent mirrors the event published by deal service
func getString(m map[string]interface{}, key string) string {
	if v, ok := m[key]; ok {
		if s, ok := v.(string); ok {
			return s
		}
	}
	return ""
}

// NewContractSignedEventHandler wires the contract.signed pipeline:
// charges → transfers → broker commissions → (RENT only) rental config +
// consolidated Rental aggregate.
//
// `rentalService` is optional — handlers built before Phase 2 passed nil and
// the chain still works (just without the consolidated Rental row). Once
// every caller is updated, this can become required.
//
// `commissionService` is also optional — when nil the SALE branch falls
// back to creating only the existing per-broker Transaction (legacy
// behaviour). When set, the SALE branch additionally persists Commission
// domain entities so admin can drive each broker's payment through the
// PENDING → APPROVED → PAID lifecycle. Issue #414.
//
// Mapping vs audit terminology (#414): a audit recomenda "createTransfer(broker)
// × N". No modelo atual da plataforma, "Transfer" é exclusivamente
// `OwnerTransfer` (locador recebendo aluguel — não comissão). O análogo
// para repasse de comissão por broker é `Commission` (toca-financial/
// internal/domain/commission), que carrega o mesmo conceito de "X reais
// pendentes ao broker Y" com lifecycle próprio (PENDING/APPROVED/PAID/
// CANCELLED). Mantemos a separação porque liquidação de aluguel e
// liquidação de comissão têm regras tributárias e bancárias distintas;
// reusar `OwnerTransfer` para broker poluiria o relatório "Meus
// Repasses" do portal do locador (issue #457).
// crossRepo and partnerRoyaltyService are optional cross-company hooks. When
// both are set, executeContractLogic detects a cross-company deal (the
// closing tenant differs from the property's owner tenant) and, on an active
// partnership, splits the commission per the partnership CommissionModel and
// records a franchise royalty. When either is nil, the cross-company step is
// skipped entirely and the pipeline behaves exactly as before.
// NewContractSignedEventHandler signature: `saleBillingPlanService` (added
// for the end-to-end billing feature) is optional — when nil the SALE
// branch falls back to the legacy single "Parcela Inicial / Sinal" charge
// for backwards compatibility with handlers built before the feature.
func NewContractSignedEventHandler(pgDB *database.PostgresDB, chargeService *ChargeService, transferService *TransferService, txService *TransactionService, rentalConfigService *RentalChargeConfigService, rentalService *RentalService, commissionService *CommissionService, crossRepo CrossCompanyLookup, partnerRoyaltyService *PartnerRoyaltyService, saleBillingPlanService *SaleBillingPlanService, commissionRulesService *CommissionRulesService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payloadMap, ok := event.Payload().(map[string]interface{})
		if !ok {
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		// Map JSON floats properly
		value := 0.0
		if v, ok := payloadMap["value"].(float64); ok {
			value = v
		}
		commissionPct := 0.0
		if c, ok := payloadMap["commission_pct"].(float64); ok {
			commissionPct = c
		}

		dealType := getString(payloadMap, "type")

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

		payload := contracts.ContractSignedEventPayload{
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

		// Parse broker participations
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

		dealID := payload.DealID
		contractID := payload.ContractID
		tenantID := payload.TenantID
		dealType = payload.Type
		customerID := payload.CustomerID
		ownerID := payload.OwnerID
		propertyID := payload.PropertyID

		// Business Rules Validations - Return Early
		if value <= 0 {
			return fmt.Errorf("invalid contract value: must be greater than 0")
		}
		if commissionPct < 0 || commissionPct > 100 {
			return fmt.Errorf("invalid commission percentage: must be between 0 and 100")
		}
		if customerID == "" || ownerID == "" {
			return fmt.Errorf("invalid contract parties: customer and owner are required")
		}

		if dealID == "" || contractID == "" {
			return fmt.Errorf("invalid contract payload: deal_id and contract_id are required")
		}

		// Audit Log
		log.Printf("[AUDIT] Generating financials for contract %s (type: %s, value: %.2f, commission: %.1f%%, tenant_id: %s)\n", contractID, dealType, value, commissionPct, tenantID)

		// Execute as an atomic transaction (simulated for PG pilot)
		if pgDB != nil {
			return executeContractLogic(ctx, chargeService, transferService, txService, rentalConfigService, rentalService, commissionService, crossRepo, partnerRoyaltyService, saleBillingPlanService, commissionRulesService, &payload, contractID, dealID, dealType, value, commissionPct, tenantID, customerID, ownerID, propertyID, startDate, endDate)
		}

		// For tests without DB
		return executeContractLogic(ctx, chargeService, transferService, txService, rentalConfigService, rentalService, commissionService, crossRepo, partnerRoyaltyService, saleBillingPlanService, commissionRulesService, &payload, contractID, dealID, dealType, value, commissionPct, tenantID, customerID, ownerID, propertyID, startDate, endDate)
	}
}

func executeContractLogic(txCtx context.Context, chargeService *ChargeService, transferService *TransferService, txService *TransactionService, rentalConfigService *RentalChargeConfigService, rentalService *RentalService, commissionService *CommissionService, crossRepo CrossCompanyLookup, partnerRoyaltyService *PartnerRoyaltyService, saleBillingPlanService *SaleBillingPlanService, commissionRulesService *CommissionRulesService, payload *contracts.ContractSignedEventPayload, contractID, dealID, dealType string, value, commissionPct float64, tenantID, customerID, ownerID, propertyID string, startDate, endDate time.Time) error {
	refMonth := time.Now().Format("2006-01")

	if isRentalDealType(dealType) {
		if rentalConfigService != nil {
			defaultDueDay := 7
			firstChargeType := rental_charge_config.SameMonthProRata
			firstChargeDate := defaultFirstChargeDate(startDate, defaultDueDay)
			monthlyCents := int64(math.Round(value * 100))
			if _, _, err := rentalConfigService.CreateAndGenerateCharges(txCtx, contractID, tenantID, customerID, ownerID, propertyID, startDate, endDate, firstChargeDate, firstChargeType, defaultDueDay, monthlyCents); err != nil {
				return fmt.Errorf("failed to generate rental charges: %v", err)
			}
		}
		// Phase 2.6 — also create the consolidated Rental aggregate so admin
		// UX (LeadDetails > Locações) and portal (PortalImoveis) can navigate
		// without traversing contract→deal manually. Idempotent on (tenant,
		// deal_id), so re-deliveries of contract.signed don't duplicate.
		if rentalService != nil && customerID != "" && ownerID != "" {
			brokerID := ""
			if len(payload.BrokerParticipations) > 0 {
				brokerID = payload.BrokerParticipations[0].BrokerID
			}
			monthlyCents := int64(math.Round(value * 100))
			if _, err := rentalService.CreateFromDeal(txCtx, CreateFromDealInput{
				TenantID:          tenantID,
				DealID:            dealID,
				ContractID:        contractID,
				PropertyID:        propertyID,
				TenantLeadID:      customerID,
				OwnerLeadID:       ownerID,
				BrokerID:          brokerID,
				StartDate:         startDate,
				EndDate:           endDate,
				MonthlyValueCents: monthlyCents,
			}); err != nil {
				// Don't fail the entire pipeline — log the orchestration error
				// and let the underlying charges still get created. The
				// rental can be backfilled by a CLI tool if needed.
				log.Printf("[WARN] CreateFromDeal failed for deal %s: %v", dealID, err)
			}
		}
	} else {
		// SALE branch. When the SaleBillingPlanService is wired (default in
		// production) we pre-generate the entire payment calendar — either
		// one charge (SINGLE / à vista) or N installments. The plan is
		// idempotent on (tenant, contract); re-deliveries of contract.signed
		// don't double-bill thanks to the partial unique index on
		// source_event_id from migration 20260518120000.
		//
		// The fallback (service==nil) preserves the historical "Parcela
		// Inicial / Sinal" single charge so handlers built before the
		// feature continue to work end-to-end with no rewiring.
		if saleBillingPlanService != nil && isSaleDealType(dealType) {
			// FASE C — operador grava forma de pagamento na esteira
			// via UpsertDraft antes da assinatura. Se houver draft
			// ativo, materializamos a partir dele; caso contrário cai
			// no fallback SINGLE (à vista) com warning visual no log
			// para o frontend exibir "Sem plano configurado, gerada
			// cobrança à vista".
			plan, _, draftErr := saleBillingPlanService.CreateFromDraft(
				txCtx, tenantID, contractID, dealID, customerID, ownerID, propertyID,
			)
			if draftErr != nil {
				return fmt.Errorf("failed to materialize SALE plan from draft: %v", draftErr)
			}
			if plan == nil {
				log.Printf("[WARN] SALE contract %s sem billing plan draft — caindo no fallback SINGLE à vista. Operador pode editar via Finance modal antes da primeira cobrança.", contractID)
				totalCents := int64(math.Round(value * 100))
				dueDate := time.Now().Add(5 * 24 * time.Hour)
				if _, _, err := saleBillingPlanService.CreateAndGenerateCharges(
					txCtx, tenantID, contractID, dealID, customerID, ownerID, propertyID,
					sale_billing_plan.ModeSingle, totalCents, 0, totalCents, 1, dueDate, 30,
					sale_billing_plan.CompositeInput{},
				); err != nil {
					return fmt.Errorf("failed to generate sale charges: %v", err)
				}
			}
		} else {
			// Legacy fallback: single charge, no SaleBillingPlan wired.
			dueDate := time.Now().Add(5 * 24 * time.Hour)
			chargeType := charge.TypeRent
			desc := "Aluguel + Encargos"
			if isSaleDealType(dealType) {
				chargeType = charge.TypeSale
				desc = "Parcela Inicial / Sinal"
			}
			if _, err := chargeService.CreateWithRefs(txCtx, contractID, dealID, customerID, customerID, ownerID, propertyID, tenantID, chargeType, desc, refMonth, value, dueDate); err != nil {
				return fmt.Errorf("failed to create charge: %v", err)
			}
		}
	}

	// 2. Owner Transfer — FASE D: NÃO mais criado aqui de forma
	// monolítica. Agora é gerado por charge paga via
	// ChargeService.MarkPaid → TransferChargeHook
	// .EnsureMonthlyForChargePaid, idempotente em
	// (tenant, contract, reference_month). Isso elimina a
	// confusão histórica que misturava commission_pct com
	// admin_fee_pct na linha do Transfer; a partir daqui o Transfer
	// usa tenant_financial_settings.AdminFeePct e o
	// contract.commission_pct fica exclusivo de comissão de broker
	// (próxima seção). transferService é mantido no parâmetro para
	// não quebrar tests/handlers que dependem da assinatura.
	_ = transferService
	commissionAmount := value * (commissionPct / 100)

	// 3. Generate Broker Commissions.
	//
	// The Transaction (ledger view) and the Commission (operational
	// lifecycle view) are both emitted for SALE. RENT uses the same
	// Transaction loop here as well — its monthly commissions are managed
	// separately by rentalConfigService — but the Commission domain
	// entities live only on the SALE path so each broker's payment has a
	// PENDING → APPROVED → PAID lifecycle attached. Issue #414.
	isSale := isSaleDealType(dealType)
	if len(payload.BrokerParticipations) > 0 {
		// Resolve percentages once so a missing/zero bp.Percentage falls
		// back to the tenant's default rule (and ultimately
		// commission.DefaultPercentages). Sharing the resolved slice
		// between the Transaction loop and the Commission loop keeps the
		// two views agreeing on the amount per broker.
		var rules []commission.Rule
		if commissionRulesService != nil {
			if r, err := commissionRulesService.Get(txCtx, tenantID); err == nil {
				rules = r
			} else {
				// Repo unavailable → fall back to package defaults; log so
				// ops sabe que o tenant rodou com defaults globais e não
				// com overrides eventualmente configurados.
				log.Printf("[WARN] commission rules lookup failed for tenant %s: %v (falling back to defaults)", tenantID, err)
			}
		}
		shares := ResolveBrokerCommissionShares(payload.BrokerParticipations, commissionAmount, rules)
		for _, share := range shares {
			desc := fmt.Sprintf("Comissão - %s (%.1f%%)", share.Role, share.Percentage)
			tx := transaction.New(contractID, transaction.TypeComissao, desc, share.Amount, time.Now(), tenantID)
			tx.Category = "Comissão"
			if err := txService.Create(txCtx, tx); err != nil {
				return fmt.Errorf("failed to create commission tx for broker %s: %v", share.BrokerID, err)
			}
		}
		// Persist Commission domain entities only for SALE — RENT keeps
		// the legacy behaviour where monthly per-broker amounts are
		// reconstituted on demand from the rental config. This guard is
		// also what lets the SALE-only audit/critério in #414 land
		// without changing RENT semantics.
		if isSale && commissionService != nil {
			for _, share := range shares {
				if share.BrokerID == "" {
					log.Printf("[WARN] SALE commission skipped (empty broker_id) for deal %s role=%s", dealID, share.Role)
					continue
				}
				// CreateWithRole carrega role + percentage + contractID na
				// Commission gravada — base para UI mostrar "captador 30%
				// = R$X" e para royalty net_commission abater deductions
				// depois (event_handler.royaltyBaseAmount).
				c, err := commissionService.CreateWithRole(txCtx, dealID, share.BrokerID, contractID, share.Role, share.Percentage, share.Amount, tenantID)
				if err != nil {
					// Don't abort the pipeline: the Transaction ledger
					// row is already in (the dinheiro está reconciliado);
					// missing Commission entity is reparable via a CLI
					// backfill but still gets surfaced via the WARN log.
					log.Printf("[WARN] failed to persist Commission for broker %s deal %s: %v", share.BrokerID, dealID, err)
					continue
				}
				audit.Record(txCtx, audit.Entry{
					Action:     "commission.created",
					EntityType: "Commission",
					EntityID:   c.ID,
					After: map[string]any{
						"deal_id":    dealID,
						"broker_id":  share.BrokerID,
						"role":       share.Role,
						"percentage": share.Percentage,
						"amount":     share.Amount,
						"status":     string(c.Status),
					},
					Metadata: map[string]any{
						"contract_id":     contractID,
						"deal_type":       dealType,
						"contract_value":  value,
						"commission_pct":  commissionPct,
						"source_trigger":  "contract.signed",
						"tenant_id":       tenantID,
					},
				})
			}
		}
	} else {
		// Fallback total commission ledger entry. No Commission entity
		// can be created here — sem broker_id não há a quem atribuir o
		// status PENDING → PAID. Log dá visibilidade para o operador
		// abrir Commission manualmente quando faz sentido.
		desc := fmt.Sprintf("Comissão Total (%.1f%%)", commissionPct)
		tx := transaction.New(contractID, transaction.TypeComissao, desc, commissionAmount, time.Now(), tenantID)
		tx.Category = "Comissão"
		if err := txService.Create(txCtx, tx); err != nil {
			return fmt.Errorf("failed to create fallback commission tx: %v", err)
		}
		if isSale && commissionService != nil {
			log.Printf("[WARN] SALE contract %s has no broker_participations — Commission entities NOT created. Open them manually if applicable.", contractID)
		}
	}

	// 4. Cross-company partnership financials.
	//
	// When the property was captured by a DIFFERENT company than the one
	// closing the deal, and an ACTIVE partnership links the two, the deal
	// commission is split per the partnership's CommissionModel and (for
	// franchise partnerships) a royalty payable is recorded for the
	// franchisor. This is best-effort: any lookup error is logged and the
	// contract pipeline continues — the dinheiro do contrato já está
	// reconciliado pelas etapas 1-3.
	applyCrossCompanyFinancials(txCtx, crossRepo, partnerRoyaltyService, txService, commissionService, contractID, dealID, propertyID, tenantID, value, commissionAmount)

	return nil
}

// CrossCompanyLookup is the subset of repository.CrossTenantRepository the
// contract.signed pipeline needs to resolve cross-company deals. Declared as
// an interface so tests can pass a fake; the production implementation is
// repository.CrossTenantRepository.
type CrossCompanyLookup interface {
	PropertyOwnerTenant(ctx context.Context, propertyID string) (string, error)
	ActivePartnershipBetween(ctx context.Context, companyA, companyB string) (*repository.PartnershipFinancials, error)
}

// applyCrossCompanyFinancials records the owner-company's commission share
// and, for franchise partnerships, the franchisor royalty. No-op when the
// cross-company hooks are not wired or the deal is single-company.
//
// commissionService (optional) é consultado para somar deductions das
// Commissions gravadas no mesmo ciclo — usado quando a partnership define
// royalty_base = "net_commission". Quando nil ou sem commissions gravadas,
// totalDeductions é 0 e net == gross (sem regressão vs. comportamento
// anterior).
func applyCrossCompanyFinancials(ctx context.Context, crossRepo CrossCompanyLookup, royaltyService *PartnerRoyaltyService, txService *TransactionService, commissionService *CommissionService, contractID, dealID, propertyID, dealTenantID string, dealValue, commissionAmount float64) {
	if crossRepo == nil {
		return // cross-company hooks not wired — preserve prior behaviour
	}
	if propertyID == "" {
		return
	}

	ownerTenant, err := crossRepo.PropertyOwnerTenant(ctx, propertyID)
	if err != nil {
		log.Printf("[WARN] cross-company: failed to resolve owner tenant for property %s: %v", propertyID, err)
		return
	}
	if ownerTenant == "" || ownerTenant == dealTenantID {
		return // single-company deal — nothing to split
	}

	pf, err := crossRepo.ActivePartnershipBetween(ctx, ownerTenant, dealTenantID)
	if err != nil {
		log.Printf("[WARN] cross-company: failed to look up partnership between %s and %s: %v", ownerTenant, dealTenantID, err)
		return
	}
	if pf == nil {
		// Cross-company deal but no active partnership — the closing
		// company keeps the full commission (no split / royalty).
		log.Printf("[INFO] cross-company deal %s (owner=%s, closer=%s) has no active partnership — no split applied", dealID, ownerTenant, dealTenantID)
		return
	}

	ownerPct, _ := pf.EffectiveCommissionModel()

	// Record the owner-company's share of the deal commission as a
	// Comissao Transaction scoped to the owner tenant. The closing tenant
	// already has its broker-commission ledger rows from step 3.
	ownerShare := commissionAmount * (ownerPct / 100)
	if ownerShare > 0 && txService != nil {
		desc := fmt.Sprintf("Comissão parceria (empresa captadora — %.1f%%)", ownerPct)
		tx := transaction.New(contractID, transaction.TypeComissao, desc, ownerShare, time.Now(), ownerTenant)
		tx.Category = "Comissão Parceria"
		if err := txService.Create(ctx, tx); err != nil {
			log.Printf("[WARN] cross-company: failed to record owner-company commission share for deal %s tenant %s: %v", dealID, ownerTenant, err)
		}
	}

	// Franchise royalty — owed by the closing franchisee to the franchisor.
	if pf.IsFranchise() && royaltyService != nil {
		// Quando o modelo é net_commission, soma deductions das
		// Commissions já persistidas para o deal. Best-effort: erro de
		// repo loga e segue com deductions=0 (= comportamento gross).
		var totalDeductions float64
		if pf.EffectiveRoyaltyBase() == "net_commission" && commissionService != nil {
			if commissions, err := commissionService.ListByDeal(ctx, dealTenantID, dealID); err == nil {
				for _, c := range commissions {
					totalDeductions += c.SumDeductions()
				}
			} else {
				log.Printf("[WARN] cross-company: failed to load commissions for deal %s to compute net deductions: %v", dealID, err)
			}
		}
		base := royaltyBaseAmount(pf.EffectiveRoyaltyBase(), dealValue, commissionAmount, totalDeductions)
		if pf.RoyaltyPercentage > 0 && base > 0 {
			// Royalty flows to the property's owner company (the franchisor
			// that captured the imóvel); the franchisee that closed the
			// deal pays it.
			if _, err := royaltyService.Create(ctx, pf.ID, dealID, contractID, dealTenantID, ownerTenant, base, pf.RoyaltyPercentage); err != nil {
				log.Printf("[WARN] cross-company: failed to record franchise royalty for deal %s partnership %s: %v", dealID, pf.ID, err)
			}
		}
	}
}

// royaltyBaseAmount resolves the amount the royalty percentage is applied to.
//   - "revenue" → deal value (bruto da venda/locação)
//   - "gross_commission" → total da comissão antes de deductions
//   - "net_commission" → total da comissão menos a soma das deductions
//     registradas nas Commissions do deal (vide event_handler.go aplica
//     deductions via commission_service.AddDeduction). Quando não há
//     deductions ainda registradas (caminho normal no momento do
//     contract.signed), net == gross — o resultado fica idêntico ao
//     comportamento anterior, sem regressão.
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

// BrokerCommissionShare carries the resolved (Percentage, Amount) tuple per
// broker so the Transaction-ledger loop and the Commission-entity loop
// agree on the numbers. Exposed (uppercase) so FinancialPreviewService
// can render the same projection without duplicating the resolution
// rules.
type BrokerCommissionShare struct {
	BrokerID   string
	Role       string
	Percentage float64
	Amount     float64
}

// ResolveBrokerCommissionShares maps the event payload's BrokerParticipations
// into a slice of fully-resolved shares. When the payload omits or zeroes
// the percentage for a role, `rules` (per-tenant overrides resolved by
// commissionRulesService, may be nil/empty for tenants ainda sem custom)
// é consultado antes do fallback para commission.DefaultPercentages —
// commission.PercentageFor já encapsula a cadeia override → default → 0.
// The function is total — every input participation produces one output
// share, even when the resolved percentage is 0 (visible in audit / logs).
//
// Exposed (uppercase) so the FinancialPreviewService can compute the
// exact same projection the contract.signed handler will materialize.
func ResolveBrokerCommissionShares(bps []contracts.BrokerParticipation, totalCommission float64, rules []commission.Rule) []BrokerCommissionShare {
	out := make([]BrokerCommissionShare, 0, len(bps))
	for _, bp := range bps {
		pct := bp.Percentage
		if pct == 0 {
			pct = commission.PercentageFor(rules, commission.Role(strings.ToLower(strings.TrimSpace(bp.Role))))
		}
		out = append(out, BrokerCommissionShare{
			BrokerID:   bp.BrokerID,
			Role:       bp.Role,
			Percentage: pct,
			Amount:     totalCommission * (pct / 100),
		})
	}
	return out
}

// isSaleDealType mirrors isRentalDealType — both predicates accept the
// English ("SALE") and the Portuguese ("venda") variants emitted by
// different upstream services. Kept as a free function so the SALE branch
// in executeContractLogic and the future #420 (UI) can share the same
// predicate.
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

		// Calculate commission
		// Default rule: 6% of deal value
		commissionAmount := value * 0.06

		fmt.Printf("Generating commission for deal %s: %.2f\n", dealID, commissionAmount)

		_, err := commService.Create(ctx, dealID, brokerID, commissionAmount, tenantID)
		return err
	}
}

// NewInvoicePaidEventHandler reacts to a charge.paid / invoice.paid event.
// It (a) marks the associated Commission rows paid via the existing
// commService.PayByDealID and (b) when payoutOrchestration is wired,
// materializes payout_orders for the operator to triage. Both legs are
// best-effort: a failure in one does not abort the other so the audit
// trail stays as complete as possible.
func NewInvoicePaidEventHandler(commService *CommissionService, payoutOrchestration *PayoutOrchestrationService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payloadMap, ok := event.Payload().(map[string]interface{})
		if !ok {
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		tenantID := getString(payloadMap, "tenant_id")
		referenceID := getString(payloadMap, "reference_id")
		chargeID := getString(payloadMap, "charge_id")
		if tenantID == "" {
			return nil
		}

		var commErr error
		if commService != nil && referenceID != "" {
			commErr = commService.PayByDealID(ctx, tenantID, referenceID)
		}

		if payoutOrchestration != nil && chargeID != "" {
			if err := payoutOrchestration.OnChargePaid(ctx, tenantID, chargeID); err != nil {
				log.Printf("[WARN] payout orchestration failed for charge %s: %v", chargeID, err)
			}
		}
		return commErr
	}
}
