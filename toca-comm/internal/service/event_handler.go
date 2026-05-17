package service

import (
	"context"
	"fmt"
	"log"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

// CommEventHandler handles incoming domain events and automates communication tasks
type CommEventHandler struct {
	msgService   *MessageService
	inAppService *InAppNotificationService
}

func NewCommEventHandler(msgService *MessageService, inAppService *InAppNotificationService) *CommEventHandler {
	return &CommEventHandler{
		msgService:   msgService,
		inAppService: inAppService,
	}
}

// HandleDealCreated automatically creates a channel when a deal is created
func (h *CommEventHandler) HandleDealCreated(ctx context.Context, event events.Event) error {
	payload, ok := event.Payload().(map[string]interface{})
	if !ok {
		return fmt.Errorf("invalid payload format for DealCreated event")
	}

	dealID, _ := payload["deal_id"].(string)
	tenantID, _ := payload["tenant_id"].(string)
	buyerID, _ := payload["buyer_id"].(string)
	brokerID, _ := payload["broker_id"].(string)
	title, _ := payload["title"].(string)

	if dealID == "" || tenantID == "" {
		return fmt.Errorf("missing deal_id or tenant_id in DealCreated event")
	}

	// Set context for the service
	ctx = pkgcontext.WithTenantID(ctx, tenantID)
	// We need a system account ID to create the channel if it's automated.
	// For now, let's use the brokerID if available, or a system constant.
	systemID := "system"
	if brokerID != "" {
		systemID = brokerID
	}
	ctx = pkgcontext.WithAccountID(ctx, systemID)
	ctx = context.WithValue(ctx, CtxSenderName, "Toca Imóveis")

	channelName := fmt.Sprintf("Negócio: %s", title)
	if title == "" {
		channelName = fmt.Sprintf("Negócio #%s", dealID[:8])
	}

	participants := []string{}
	if buyerID != "" {
		participants = append(participants, buyerID)
	}
	if brokerID != "" {
		participants = append(participants, brokerID)
	}

	// Create Channel
	ch, err := h.msgService.CreateChannel(ctx, channelName, message.ChannelTypeDeal, participants, dealID, "deal")
	if err != nil {
		log.Printf("Failed to auto-create channel for deal %s: %v", dealID, err)
		return err
	}

	// Send an initial automated message
	content := "Canal de comunicação criado automaticamente para este negócio. Todos os participantes já foram adicionados."

	// Add content_type system
	ctx = context.WithValue(ctx, CtxContentType, "system")

	_, err = h.msgService.SendMessage(ctx, ch.ID, content)
	if err != nil {
		log.Printf("Failed to send welcome message for deal %s: %v", dealID, err)
	}

	log.Printf("Successfully created automated channel for deal %s", dealID)
	return nil
}

// HandleLeadCreated could automatically create a channel or send a welcome message
func (h *CommEventHandler) HandleLeadCreated(ctx context.Context, event events.Event) error {
	// Implementation similar to HandleDealCreated
	return nil
}

// HandleLeadAssigned envia notificação em tempo real quando um lead é atribuído via roleta.
func (h *CommEventHandler) HandleLeadAssigned(ctx context.Context, event events.Event) error {
	payload, ok := event.Payload().(map[string]interface{})
	if !ok {
		return fmt.Errorf("invalid payload format for LeadAssigned event")
	}

	tenantID, _ := payload["tenant_id"].(string)
	if tenantID == "" {
		return fmt.Errorf("missing tenant_id in LeadAssigned event")
	}

	leadID, _ := payload["lead_id"].(string)
	brokerID, _ := payload["broker_id"].(string)
	status, _ := payload["status"].(string)
	method, _ := payload["method"].(string)

	broadcastPayload := map[string]interface{}{
		"lead_id":   leadID,
		"broker_id": brokerID,
		"status":    status,
		"method":    method,
	}

	// Broadcast para todos os usuários conectados desse tenant (o frontend pode reagir atualizando a lista)
	if h.msgService != nil && h.msgService.Hub() != nil {
		hub := h.msgService.Hub()
		connectedUsers := hub.GetTenantUserIDs(tenantID)
		if len(connectedUsers) > 0 {
			hub.BroadcastEvent(tenantID, connectedUsers, "lead_assigned", broadcastPayload)
		}
	}

	if h.inAppService != nil {
		err := h.inAppService.Create(
			ctx,
			tenantID,
			brokerID,
			"lead_assigned", // Assuming InAppTypeLeadAssigned is just a string alias
			"important",
			"Novo Lead Atribuído",
			"Um novo lead foi atribuído a você.",
			"/leads/"+leadID,
			broadcastPayload,
		)
		if err != nil {
			log.Printf("Failed to create in-app notification for lead assigned: %v", err)
		}
	}

	log.Printf("Broadcasted lead_assigned for tenant %s: lead %s -> broker %s", tenantID, leadID, brokerID)
	return nil
}

// HandleRouletteConfigUpdated repassa a notificação de mudança de
// configuração da roleta para todos os usuários conectados ao tenant.
// O FE invalida a query local e mostra um toast quando a mudança veio
// de outro admin. Fix da seam P1.6 do review de Roleta — antes não
// existia broadcast e dois admins se sobrescreviam silenciosamente.
func (h *CommEventHandler) HandleRouletteConfigUpdated(ctx context.Context, event events.Event) error {
	payload, ok := event.Payload().(map[string]interface{})
	if !ok {
		return fmt.Errorf("invalid payload format for RouletteConfigUpdated event")
	}

	tenantID, _ := payload["tenant_id"].(string)
	if tenantID == "" {
		return fmt.Errorf("missing tenant_id in RouletteConfigUpdated event")
	}

	broadcastPayload := map[string]interface{}{
		"tenant_id":      tenantID,
		"actor_id":       payload["actor_id"],
		"actor_email":    payload["actor_email"],
		"changed_fields": payload["changed_fields"],
		"updated_at":     payload["updated_at"],
	}

	if h.msgService != nil && h.msgService.Hub() != nil {
		hub := h.msgService.Hub()
		connectedUsers := hub.GetTenantUserIDs(tenantID)
		if len(connectedUsers) > 0 {
			hub.BroadcastEvent(tenantID, connectedUsers, "roulette_config_updated", broadcastPayload)
		}
	}

	log.Printf("Broadcasted roulette_config_updated for tenant %s by actor %v", tenantID, payload["actor_id"])
	return nil
}

// HandleBrokerChanged broadcasts a "broker_changed" event to all WebSocket clients of the
// affected tenant so they can re-fetch the broker list without waiting for revalidate-on-focus
// (closes the inconsistency window when admins edit/add/remove brokers from another tab).
//
// The event source is `broker.updated` (publicado pelo toca-crm em Create/Update/Delete) —
// renomeamos para `broker_changed` no payload WS para que o frontend trate todos os casos
// de mudança com um único subscriber.
func (h *CommEventHandler) HandleBrokerChanged(_ context.Context, event events.Event) error {
	payload, ok := event.Payload().(map[string]interface{})
	if !ok {
		return fmt.Errorf("invalid payload format for BrokerUpdated event")
	}

	tenantID, _ := payload["tenant_id"].(string)
	if tenantID == "" {
		return fmt.Errorf("missing tenant_id in BrokerUpdated event")
	}

	brokerID, _ := payload["broker_id"].(string)
	name, _ := payload["name"].(string)
	role, _ := payload["role"].(string)
	avatar, _ := payload["avatar"].(string)
	active, _ := payload["active"].(bool)
	paused, _ := payload["paused"].(bool)

	broadcastPayload := map[string]interface{}{
		"broker_id": brokerID,
		"tenant_id": tenantID,
		"name":      name,
		"role":      role,
		"avatar":    avatar,
		"active":    active,
		"paused":    paused,
	}

	// Broadcast a todos os usuários conectados deste tenant — o frontend reage chamando
	// refreshBrokers() para revalidar a lista local. Falha de broadcast é apenas logada
	// (o cliente ainda tem o revalidate-on-focus como fallback).
	if h.msgService != nil && h.msgService.Hub() != nil {
		hub := h.msgService.Hub()
		connectedUsers := hub.GetTenantUserIDs(tenantID)
		if len(connectedUsers) > 0 {
			hub.BroadcastEvent(tenantID, connectedUsers, "broker_changed", broadcastPayload)
		}
	}

	log.Printf("Broadcasted broker_changed for tenant %s: broker %s (active=%v)", tenantID, brokerID, active)
	return nil
}

// HandlePortalLeadReceived broadcasts a real-time notification when a lead is received from a portal
func (h *CommEventHandler) HandlePortalLeadReceived(ctx context.Context, event events.Event) error {
	payload, ok := event.Payload().(map[string]interface{})
	if !ok {
		return fmt.Errorf("invalid payload format for PortalLeadReceived event")
	}

	tenantID, _ := payload["tenant_id"].(string)
	if tenantID == "" {
		return fmt.Errorf("missing tenant_id in PortalLeadReceived event")
	}

	portalLeadID, _ := payload["portal_lead_id"].(string)
	crmLeadID, _ := payload["crm_lead_id"].(string)
	portal, _ := payload["portal"].(string)
	leadName, _ := payload["lead_name"].(string)
	leadEmail, _ := payload["lead_email"].(string)
	propertyID, _ := payload["property_id"].(string)

	// Broadcast to all connected users of this tenant
	broadcastPayload := map[string]interface{}{
		"portal_lead_id": portalLeadID,
		"crm_lead_id":    crmLeadID,
		"portal":         portal,
		"lead_name":      leadName,
		"lead_email":     leadEmail,
		"property_id":    propertyID,
	}

	// Broadcast to all connected users of this tenant via WebSocket
	if h.msgService != nil && h.msgService.Hub() != nil {
		hub := h.msgService.Hub()
		connectedUsers := hub.GetTenantUserIDs(tenantID)
		if len(connectedUsers) > 0 {
			hub.BroadcastEvent(tenantID, connectedUsers, "portal_lead_received", broadcastPayload)
		}
	}

	log.Printf("Broadcasted portal_lead_received event for tenant %s: lead %s from %s", tenantID, leadName, portal)
	return nil
}
