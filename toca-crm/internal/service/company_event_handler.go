package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
)

// BrokerBootstrapRepository inserts the tenant owner's broker row idempotently
// outside of a user-authenticated HTTP request.
type BrokerBootstrapRepository interface {
	CreateIfMissingService(ctx context.Context, b *broker.Broker) (bool, error)
}

// NewCompanyCreatedBrokerHandler handles `company.created` by ensuring the
// company owner already exists as an active admin broker in toca-crm, avoiding
// capturing-broker validation errors on the first property/captação.
func NewCompanyCreatedBrokerHandler(repo BrokerBootstrapRepository) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		if repo == nil {
			return nil
		}
		raw, err := json.Marshal(event.Payload())
		if err != nil {
			return events.MarkPermanent(fmt.Errorf("marshal company.created payload: %w", err))
		}
		var payload contracts.CompanyCreatedEventPayload
		if err := json.Unmarshal(raw, &payload); err != nil {
			return events.MarkPermanent(fmt.Errorf("decode company.created payload: %w", err))
		}
		companyID := strings.TrimSpace(payload.CompanyID)
		ownerID := strings.TrimSpace(payload.OwnerID)
		if companyID == "" || ownerID == "" {
			return events.MarkPermanent(fmt.Errorf("company.created missing company_id or owner_id"))
		}

		email := strings.TrimSpace(payload.OwnerEmail)
		name := strings.TrimSpace(payload.OwnerName)
		if name == "" {
			name = email
		}
		if name == "" {
			name = "Administrador"
		}

		b := broker.New(name, "admin", email, companyID)
		b.ID = ownerID
		b.Phone = strings.TrimSpace(payload.OwnerPhone)
		b.Avatar = strings.TrimSpace(payload.OwnerAvatar)

		created, err := repo.CreateIfMissingService(ctx, b)
		if err != nil {
			return err
		}
		if created {
			logger.Info("Provisioned owner broker from company.created", "tenant_id", companyID, "broker_id", ownerID)
		}
		return nil
	}
}
