package service

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// DealConvertedEvent mirrors the event published by deal service
type DealConvertedEvent struct {
	DealID    string    `json:"deal_id"`
	BrokerID  string    `json:"broker_id"`
	Value     float64   `json:"value"`
	TenantID  string    `json:"tenant_id"`
	Timestamp time.Time `json:"timestamp"`
}

func (e DealConvertedEvent) Name() string {
	return "deal.converted"
}

// ContractSignedEvent mirrors the event published by deal service
type BrokerParticipationPayload struct {
	BrokerID   string  `json:"broker_id"`
	Role       string  `json:"role"`
	Percentage float64 `json:"percentage"`
}

type ContractSignedEvent struct {
	ContractID           string                       `json:"contract_id"`
	DealID               string                       `json:"deal_id"`
	TenantID             string                       `json:"tenant_id"`
	SignedAt             string                       `json:"signed_at"`
	Type                 string                       `json:"type"`
	Value                float64                      `json:"value"`
	CommissionPct        float64                      `json:"commission_pct"`
	CustomerID           string                       `json:"customer_id"`
	OwnerID              string                       `json:"owner_id"`
	PropertyID           string                       `json:"property_id"`
	BrokerParticipations []BrokerParticipationPayload `json:"broker_participations"`
}

func (e ContractSignedEvent) Name() string {
	return "contract.signed"
}

func (e ContractSignedEvent) Payload() interface{} {
	return e
}

func NewContractSignedEventHandler(db *database.MongoDB, chargeService *ChargeService, transferService *TransferService, txService *TransactionService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payload, ok := event.Payload().(map[string]interface{})
		if !ok {
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		dealID, _ := payload["deal_id"].(string)
		contractID, _ := payload["contract_id"].(string)
		tenantID, _ := payload["tenant_id"].(string)

		// Map JSON floats properly
		value := 0.0
		if v, ok := payload["value"].(float64); ok {
			value = v
		}
		commissionPct := 0.0
		if c, ok := payload["commission_pct"].(float64); ok {
			commissionPct = c
		}
		
		dealType, _ := payload["type"].(string)
		customerID, _ := payload["customer_id"].(string)
		ownerID, _ := payload["owner_id"].(string)
		propertyID, _ := payload["property_id"].(string)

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
		return db.WithTransaction(ctx, func(txCtx context.Context) error {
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
			if bpsRaw, ok := payload["broker_participations"].([]interface{}); ok && len(bpsRaw) > 0 {
				for _, bpRaw := range bpsRaw {
					bp, ok := bpRaw.(map[string]interface{})
					if !ok {
						continue
					}
					brokerID, _ := bp["broker_id"].(string)
					role, _ := bp["role"].(string)
					percentage, _ := bp["percentage"].(float64)
					
					brokerShare := commissionAmount * (percentage / 100)
					desc := fmt.Sprintf("Comissão - %s (%.1f%%)", role, percentage)
					
					tx := transaction.New(contractID, transaction.TypeComissao, desc, brokerShare, time.Now(), tenantID)
					tx.Category = "Comissão"
					if err := txService.Create(txCtx, tx); err != nil {
						return fmt.Errorf("failed to create commission tx for broker %s: %v", brokerID, err)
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
		})
	}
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
			// Try checking if fields are different types (e.g. float64 for value)
			// JSON numbers are float64 by default in Go map[string]interface{}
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

func (e ContractSignedEvent) EventID() string {
	return ""
}

func (e DealConvertedEvent) EventID() string {
	return ""
}
