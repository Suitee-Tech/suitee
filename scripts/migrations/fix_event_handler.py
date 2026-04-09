import os

filepath = 'toca-financial/internal/service/event_handler.go'
with open(filepath, 'r') as f:
    content = f.read()

# Replace NewContractSignedEventHandler body to use the new typed payload
new_contract_handler = """func NewContractSignedEventHandler(db *database.MongoDB, chargeService *ChargeService, transferService *TransferService, txService *TransactionService) events.EventHandler {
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
DealID:        payloadMap["deal_id"].(string),
ContractID:    payloadMap["contract_id"].(string),
TenantID:      payloadMap["tenant_id"].(string),
Value:         value,
CommissionPct: commissionPct,
Type:          payloadMap["type"].(string),
CustomerID:    payloadMap["customer_id"].(string),
OwnerID:       payloadMap["owner_id"].(string),
PropertyID:    payloadMap["property_id"].(string),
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
log.Printf("[AUDIT] Generating financials for contract %s (type: %s, value: %.2f, commission: %.1f%%, tenant_id: %s)\\n", contractID, dealType, value, commissionPct, tenantID)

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
})
}
}"""

import re
content = re.sub(r'func NewContractSignedEventHandler.*?return nil\n\t\t\}\)\n\t\}\n\}', new_contract_handler, content, flags=re.DOTALL)

# Delete existing duplicates of ContractSignedEvent and DealConvertedEvent struct
content = re.sub(r'type DealConvertedEvent struct \{.*?\}\n\n', '', content, flags=re.DOTALL)
content = re.sub(r'func \(e DealConvertedEvent\) Name\(\) string \{.*?\}\n\n', '', content, flags=re.DOTALL)
content = re.sub(r'type BrokerParticipationPayload struct \{.*?\}\n\n', '', content, flags=re.DOTALL)
content = re.sub(r'type ContractSignedEvent struct \{.*?\}\n\n', '', content, flags=re.DOTALL)
content = re.sub(r'func \(e ContractSignedEvent\) Name\(\) string \{.*?\}\n\n', '', content, flags=re.DOTALL)
content = re.sub(r'func \(e ContractSignedEvent\) Payload\(\) interface\{\} \{.*?\}\n\n', '', content, flags=re.DOTALL)
content = re.sub(r'func \(e ContractSignedEvent\) EventID\(\) string \{.*?\}\n\n', '', content, flags=re.DOTALL)
content = re.sub(r'func \(e DealConvertedEvent\) EventID\(\) string \{.*?\}\n', '', content, flags=re.DOTALL)

with open(filepath, 'w') as f:
    f.write(content)

print("Event handler fixed.")
