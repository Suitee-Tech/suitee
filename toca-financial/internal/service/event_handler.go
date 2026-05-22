package service

import (
	"context"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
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
func NewContractSignedEventHandler(pgDB *database.PostgresDB, chargeService *ChargeService, transferService *TransferService, txService *TransactionService, rentalConfigService *RentalChargeConfigService, rentalService *RentalService, distributionService *DistributionService) events.EventHandler {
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
			return executeContractLogic(ctx, chargeService, transferService, txService, rentalConfigService, rentalService, distributionService, &payload, contractID, dealID, dealType, value, commissionPct, tenantID, customerID, ownerID, propertyID, startDate, endDate)
		}

		// For tests without DB
		return executeContractLogic(ctx, chargeService, transferService, txService, rentalConfigService, rentalService, distributionService, &payload, contractID, dealID, dealType, value, commissionPct, tenantID, customerID, ownerID, propertyID, startDate, endDate)
	}
}

func executeContractLogic(txCtx context.Context, chargeService *ChargeService, transferService *TransferService, txService *TransactionService, rentalConfigService *RentalChargeConfigService, rentalService *RentalService, distributionService *DistributionService, payload *contracts.ContractSignedEventPayload, contractID, dealID, dealType string, value, commissionPct float64, tenantID, customerID, ownerID, propertyID string, startDate, endDate time.Time) error {
	refMonth := time.Now().Format("2006-01")
	var err error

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
		// 1. Generate Charge
		dueDate := time.Now().Add(5 * 24 * time.Hour) // Due in 5 days
		chargeType := charge.TypeRent
		desc := "Aluguel + Encargos"
		if dealType == "SALE" || dealType == "venda" {
			chargeType = charge.TypeSale
			desc = "Parcela Inicial / Sinal"
		}

		// Use CreateWithRefs so the charge denormalizes deal_id + customer
		// lead id — this is what enables LeadDetails "Cobranças" to query
		// `?lead_id=X` and EsteiraDealDetails to show charges per deal
		// without joining contract→deal.
		_, err = chargeService.CreateWithRefs(txCtx, contractID, dealID, customerID, customerID, ownerID, propertyID, tenantID, chargeType, desc, refMonth, value, dueDate)
		if err != nil {
			return fmt.Errorf("failed to create charge: %v", err)
		}
	}

	// 2. Generate Owner Transfer
	commissionAmount := value * (commissionPct / 100)
	_, err = transferService.Create(txCtx, contractID, ownerID, propertyID, tenantID, refMonth, value, commissionPct, 0, 0, nil, "Repasse gerado automaticamente pelo contrato")
	if err != nil {
		return fmt.Errorf("failed to create transfer: %v", err)
	}

	// 3. Generate Broker Commissions
	if len(payload.BrokerParticipations) > 0 {
		for _, bp := range payload.BrokerParticipations {
			brokerShare := commissionAmount * (bp.Percentage / 100)
			desc := fmt.Sprintf("Comissão - %s (%.1f%%)", bp.Role, bp.Percentage)

			tx := transaction.New(contractID, transaction.TypeComissao, desc, brokerShare, time.Now(), tenantID)
			tx.Category = "Comissão"
			if err := txService.Create(txCtx, tx); err != nil {
				return fmt.Errorf("failed to create commission tx for broker %s: %v", bp.BrokerID, err)
			}
		}

		// Co-brokerage split — record each broker's share as a trackable
		// obligation ("Distribuição Programada"). Best-effort: a failure here
		// must not abort the contract pipeline.
		if distributionService != nil {
			brokers := make([]CoBrokerageBroker, 0, len(payload.BrokerParticipations))
			for _, bp := range payload.BrokerParticipations {
				brokers = append(brokers, CoBrokerageBroker{
					BrokerID:   bp.BrokerID,
					Role:       bp.Role,
					Percentage: bp.Percentage,
				})
			}
			commissionCents := int64(math.Round(commissionAmount * 100))
			if _, derr := distributionService.CreateCoBrokerageSplit(txCtx, tenantID, dealID, contractID, refMonth, commissionCents, brokers); derr != nil {
				log.Printf("[WARN] co-brokerage split failed for deal %s: %v", dealID, derr)
			}
		}
	} else {
		// Fallback total commission
		desc := fmt.Sprintf("Comissão Total (%.1f%%)", commissionPct)
		tx := transaction.New(contractID, transaction.TypeComissao, desc, commissionAmount, time.Now(), tenantID)
		tx.Category = "Comissão"
		if err := txService.Create(txCtx, tx); err != nil {
			return fmt.Errorf("failed to create fallback commission tx: %v", err)
		}
	}

	return nil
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

func NewInvoicePaidEventHandler(commService *CommissionService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payloadMap, ok := event.Payload().(map[string]interface{})
		if !ok {
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		tenantID := getString(payloadMap, "tenant_id")
		referenceID := getString(payloadMap, "reference_id")
		if tenantID == "" || referenceID == "" {
			return nil
		}

		return commService.PayByDealID(ctx, tenantID, referenceID)
	}
}
