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
	msgService *MessageService
}

func NewCommEventHandler(msgService *MessageService) *CommEventHandler {
	return &CommEventHandler{
		msgService: msgService,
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
	ctx = context.WithValue(ctx, "sender_name", "Toca Imóveis")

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
	ctx = context.WithValue(ctx, "content_type", "system")
	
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