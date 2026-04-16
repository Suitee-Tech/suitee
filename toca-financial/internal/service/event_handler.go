package service

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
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

func NewContractSignedEventHandler(db *database.MongoDB, chargeService *ChargeService, transferService *TransferService, txService *TransactionService) events.EventHandler {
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
		
		payload := contracts.ContractSignedEventPayload{
			DealID:        getString(payloadMap, "deal_id"),
			ContractID:    getString(payloadMap, "contract_id"),
			TenantID:      getString(payloadMap, "tenant_id"),
			Value:         value,
			CommissionPct: commissionPct,
			Type:          getString(payloadMap, "type"),
			CustomerID:    getString(payloadMap, "customer_id"),
			OwnerID:       getString(payloadMap, "owner_id"),
			PropertyID:    getString(payloadMap, "property_id"),
		}

// Parse broker participations
if bpsRaw, ok := payloadMap["broker_participations"].([]interface{}); ok && len(bpsRaw) > 0 {
for _, bpRaw := range bpsRaw {
if bpMap, ok := bpRaw.(map[string]interface{}); ok {
bp := contracts.BrokerParticipation{}
if v, ok := bpMap["broker_id"].(string); ok { bp.BrokerID = v }
if v, ok := bpMap["role"].(string); ok { bp.Role = v }
if v, ok := bpMap["percentage"].(float64); ok { bp.Percentage = v }
payload.BrokerParticipations = append(payload.BrokerParticipations, bp)
}
}
}

dealID := payload.DealID
contractID := payload.ContractID
tenantID := payload.TenantID
dealType := payload.Type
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

// Execute as an atomic transaction
		if db != nil {
			return db.WithTransaction(ctx, func(txCtx context.Context) error {
				return executeContractLogic(txCtx, chargeService, transferService, txService, &payload, contractID, dealType, value, commissionPct, tenantID, customerID, ownerID, propertyID)
			})
		}
		
		// For tests without DB
		return executeContractLogic(ctx, chargeService, transferService, txService, &payload, contractID, dealType, value, commissionPct, tenantID, customerID, ownerID, propertyID)
	}
}

func executeContractLogic(txCtx context.Context, chargeService *ChargeService, transferService *TransferService, txService *TransactionService, payload *contracts.ContractSignedEventPayload, contractID, dealType string, value, commissionPct float64, tenantID, customerID, ownerID, propertyID string) error {
	// 1. Generate Charge
	dueDate := time.Now().Add(5 * 24 * time.Hour) // Due in 5 days
	chargeType := charge.TypeRent
	desc := "Aluguel + Encargos"
	if dealType == "SALE" || dealType == "venda" {
		chargeType = charge.TypeSale
		desc = "Parcela Inicial / Sinal"
	}
	
	refMonth := time.Now().Format("2006-01")
	_, err := chargeService.Create(txCtx, contractID, customerID, ownerID, propertyID, tenantID, chargeType, desc, refMonth, value, dueDate)
	if err != nil {
		return fmt.Errorf("failed to create charge: %v", err)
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
