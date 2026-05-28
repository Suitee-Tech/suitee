package services

import (
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-ops/internal/models/ticket"
	"github.com/oginoino/toca/toca-ops/internal/service"
)

type TicketService = service.TicketService

type CreateTicketRequest = service.CreateTicketRequest
type AddCommentRequest = service.AddCommentRequest

func NewTicketService(repo ticket.Repository, eventBus events.EventBus) *TicketService {
	return service.NewTicketService(repo, eventBus)
}
