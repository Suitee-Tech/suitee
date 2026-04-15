package service

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
)

type EventConsumer struct {
	eventBus      events.EventBus
	msgService    *MessageService
	inAppService  *InAppNotificationService
}

func NewEventConsumer(eventBus events.EventBus, msgService *MessageService, inAppService *InAppNotificationService) *EventConsumer {
	return &EventConsumer{
		eventBus:     eventBus,
		msgService:   msgService,
		inAppService: inAppService,
	}
}

func (c *EventConsumer) Start(ctx context.Context) error {
	// deal.created -> Ensure Channel
	err := c.eventBus.SubscribeWithQueue("comm_deal_created", "deal.created", func(ctx context.Context, evt events.Event) error {
		var payload struct {
			DealID            string `json:"deal_id"`
			TenantID          string `json:"tenant_id"`
			CustomerAccountID string `json:"customer_account_id"`
			BrokerID          string `json:"broker_id"`
		}
		b, _ := json.Marshal(evt.Payload())
		if err := json.Unmarshal(b, &payload); err != nil {
			return err
		}

		participants := []string{}
		if payload.CustomerAccountID != "" {
			participants = append(participants, payload.CustomerAccountID)
		}
		if payload.BrokerID != "" {
			participants = append(participants, payload.BrokerID)
		}

		_, err := c.msgService.EnsureChannelForDeal(ctx, payload.TenantID, payload.DealID, participants)
		return err
	})
	if err != nil {
		return err
	}

	// client.ticket.created -> Notify
	err = c.eventBus.SubscribeWithQueue("comm_ticket_created", "client.ticket.created", func(ctx context.Context, evt events.Event) error {
		var payload struct {
			TicketID          string `json:"ticket_id"`
			DealID            string `json:"deal_id"`
			TenantID          string `json:"tenant_id"`
			CustomerAccountID string `json:"customer_account_id"`
			Category          string `json:"category"`
		}
		b, _ := json.Marshal(evt.Payload())
		json.Unmarshal(b, &payload)

		channels, _ := c.msgService.repo.ListChannels(ctx, payload.TenantID, "", payload.DealID)
		for _, ch := range channels {
			if ch.Type == message.ChannelTypeDeal {
				for _, p := range ch.Participants {
					if p != payload.CustomerAccountID {
						data := map[string]interface{}{"tenant_id": payload.TenantID, "deal_id": payload.DealID, "ticket_id": payload.TicketID}
						c.inAppService.Create(ctx, payload.TenantID, p, notification.InAppTypeSystem, notification.PriorityImportant, "Novo Chamado", fmt.Sprintf("Chamado de manutenção criado: %s", payload.Category), "/chamados", data)
					}
				}
			}
		}

		return nil
	})
	if err != nil {
		return err
	}

	// client.appointment.requested -> Notify
	err = c.eventBus.SubscribeWithQueue("comm_appointment_requested", "client.appointment.requested", func(ctx context.Context, evt events.Event) error {
		var payload struct {
			AppointmentID     string `json:"appointment_id"`
			DealID            string `json:"deal_id"`
			TenantID          string `json:"tenant_id"`
			Date              string `json:"date"`
			CustomerAccountID string `json:"customer_account_id"`
		}
		b, _ := json.Marshal(evt.Payload())
		json.Unmarshal(b, &payload)

		channels, _ := c.msgService.repo.ListChannels(ctx, payload.TenantID, "", payload.DealID)
		for _, ch := range channels {
			if ch.Type == message.ChannelTypeDeal {
				for _, p := range ch.Participants {
					if p != payload.CustomerAccountID {
						data := map[string]interface{}{"tenant_id": payload.TenantID, "deal_id": payload.DealID}
						c.inAppService.Create(ctx, payload.TenantID, p, notification.InAppTypeSystem, notification.PriorityNormal, "Visita Solicitada", fmt.Sprintf("Visita solicitada para %s", payload.Date), "/agenda", data)
					}
				}
			}
		}

		return nil
	})
	if err != nil {
		return err
	}

	// client.document.uploaded -> Notify
	err = c.eventBus.SubscribeWithQueue("comm_document_uploaded", "client.document.uploaded", func(ctx context.Context, evt events.Event) error {
		var payload struct {
			DealID            string `json:"deal_id"`
			FileName          string `json:"file_name"`
			TenantID          string `json:"tenant_id"`
			CustomerAccountID string `json:"customer_account_id"`
		}
		b, _ := json.Marshal(evt.Payload())
		json.Unmarshal(b, &payload)

		channels, _ := c.msgService.repo.ListChannels(ctx, payload.TenantID, "", payload.DealID)
		for _, ch := range channels {
			if ch.Type == message.ChannelTypeDeal {
				for _, p := range ch.Participants {
					if p != payload.CustomerAccountID {
						data := map[string]interface{}{"tenant_id": payload.TenantID, "deal_id": payload.DealID}
						c.inAppService.Create(ctx, payload.TenantID, p, notification.InAppTypeSystem, notification.PriorityNormal, "Documento Enviado", fmt.Sprintf("Documento enviado: %s", payload.FileName), fmt.Sprintf("/esteira/deals/%s", payload.DealID), data)
					}
				}
			}
		}

		return nil
	})

	return err
}
