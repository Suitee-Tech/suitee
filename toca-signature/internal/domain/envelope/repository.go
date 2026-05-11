package envelope

import "context"

// Repository é a interface de persistência do agregado SignatureEnvelope.
// As implementações devem respeitar tenant_id em queries que recebem tenantID,
// e usar pool service-role para os métodos sem tenant (chamados pelo webhook
// handler que chega sem JWT).
type Repository interface {
	Create(ctx context.Context, e *SignatureEnvelope) error
	Update(ctx context.Context, e *SignatureEnvelope) error

	GetByID(ctx context.Context, tenantID, id string) (*SignatureEnvelope, error)
	GetByContractID(ctx context.Context, tenantID, contractID string) (*SignatureEnvelope, error)

	// GetByExternalID busca o envelope a partir do ID retornado pela Clicksign.
	// Service-scope: NÃO recebe tenantID porque o webhook chega sem JWT, mas
	// retorna o envelope com tenant_id para que o caller propague no contexto.
	GetByExternalID(ctx context.Context, externalEnvelopeID string) (*SignatureEnvelope, error)

	ListByTenant(ctx context.Context, tenantID string, status *Status) ([]*SignatureEnvelope, error)

	// AppendWebhookEvent grava o webhook bruto para auditoria. Retorna o ID do
	// registro criado para que MarkWebhookProcessed possa ser chamado depois.
	AppendWebhookEvent(ctx context.Context, externalEnvelopeID, eventType, deliveryID string, body []byte, sigHeader, sourceIP string) (string, error)
	MarkWebhookProcessed(ctx context.Context, webhookID string, processError string) error
}
