package service

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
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
type ContractSignedEvent struct {
	ContractID string `json:"contract_id"`
	DealID     string `json:"deal_id"`
	TenantID   string `json:"tenant_id"`
	SignedAt   string `json:"signed_at"`
}

func (e ContractSignedEvent) Name() string {
	return "contract.signed"
}

func (e ContractSignedEvent) Payload() interface{} {
	return e
}

func NewContractSignedEventHandler(invService *InvoiceService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payload, ok := event.Payload().(map[string]interface{})
		if !ok {
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		dealID, _ := payload["deal_id"].(string)
		contractID, _ := payload["contract_id"].(string)
		tenantID, _ := payload["tenant_id"].(string)

		if dealID == "" || contractID == "" {
			return nil
		}

		// Generate Invoice
		// Default amount for now (e.g. rent value or fee)
		// Ideally we would fetch deal details to get value
		amount := 1000.00                             // Placeholder
		dueDate := time.Now().Add(5 * 24 * time.Hour) // Due in 5 days

		fmt.Printf("Generating invoice for contract %s: %.2f\n", contractID, amount)

		_, err := invService.Create(ctx, contractID, "unknown-payer", amount, dueDate, invoice.TypeFee, tenantID)
		return err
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
