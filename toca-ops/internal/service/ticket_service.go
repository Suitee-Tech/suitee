package service

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-ops/internal/domain/ticket"
)

type TicketService struct {
	repo     ticket.Repository
	eventBus events.EventBus
}

func NewTicketService(repo ticket.Repository, eventBus events.EventBus) *TicketService {
	return &TicketService{repo: repo, eventBus: eventBus}
}

type CreateTicketRequest struct {
	TenantID           string
	DealID             string
	PropertyID         string
	Type               ticket.TicketType
	Category           string
	Subject            string
	Description        string
	Priority           ticket.TicketPriority
	RequesterAccountID string
	RequesterName      string
	RequesterEmail     string
}

func (s *TicketService) Create(ctx context.Context, req CreateTicketRequest) (*ticket.Ticket, error) {
	if strings.TrimSpace(req.TenantID) == "" {
		return nil, fmt.Errorf("tenant_id is required")
	}
	if strings.TrimSpace(req.RequesterAccountID) == "" {
		return nil, fmt.Errorf("requester_account_id is required")
	}
	if strings.TrimSpace(req.Subject) == "" {
		return nil, fmt.Errorf("subject is required")
	}

	tType := req.Type
	if tType == "" {
		tType = ticket.TicketTypeGeneral
	}
	priority := req.Priority
	if priority == "" {
		priority = ticket.TicketPriorityMedium
	}
	category := strings.TrimSpace(req.Category)
	if category == "" {
		category = "general"
	}

	t := ticket.New(req.TenantID, strings.TrimSpace(req.DealID), strings.TrimSpace(req.PropertyID), tType, category, strings.TrimSpace(req.Subject), strings.TrimSpace(req.Description), priority, req.RequesterAccountID, strings.TrimSpace(req.RequesterName), strings.TrimSpace(req.RequesterEmail))
	if err := s.repo.Create(ctx, t); err != nil {
		return nil, err
	}

	// Audit trail (#469). Sem isso, o /audit-trail global do J10 não vê
	// criação de tickets, e investigações de SLA/escalation ficam cegas.
	audit.Record(ctx, audit.Entry{
		Action:     "ticket.created",
		EntityType: "ticket",
		EntityID:   t.ID,
		After: audit.Snapshot(t,
			"id", "tenant_id", "deal_id", "property_id", "type", "category",
			"subject", "status", "priority", "requester_account_id",
		),
		Metadata: map[string]any{
			"requester_email": t.RequesterEmail,
		},
	})

	if s.eventBus != nil {
		evt := contracts.TicketCreatedEvent{
			Data: contracts.TicketCreatedEventPayload{
				TicketID:          t.ID,
				DealID:            t.DealID,
				TenantID:          t.TenantID,
				CustomerAccountID: t.RequesterAccountID,
				Type:              string(t.Type),
				Category:          t.Category,
				Subject:           t.Subject,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue ticket.created event for ticket=%s: %v", t.ID, err)
		}
	}

	return t, nil
}

func (s *TicketService) List(ctx context.Context, tenantID string, filters ticket.ListFilters) ([]*ticket.Ticket, int64, error) {
	if tenantID == "" {
		return nil, 0, fmt.Errorf("tenant_id is required")
	}
	return s.repo.List(ctx, tenantID, filters)
}

func (s *TicketService) GetByID(ctx context.Context, tenantID, id string) (*ticket.Ticket, error) {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("ticket not found")
	}
	return t, nil
}

func (s *TicketService) GetByIDInternal(ctx context.Context, tenantID, id string) (*ticket.Ticket, error) {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("ticket not found")
	}
	return t, nil
}

func (s *TicketService) UpdateStatus(ctx context.Context, tenantID, id string, newStatus ticket.TicketStatus) (*ticket.Ticket, error) {
	t, err := s.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	oldStatus := t.Status
	t.Status = newStatus
	now := time.Now()
	if newStatus == ticket.TicketStatusResolved && t.ResolvedAt == nil {
		t.ResolvedAt = &now
	}
	if newStatus == ticket.TicketStatusClosed && t.ClosedAt == nil {
		t.ClosedAt = &now
	}

	if err := s.repo.Update(ctx, t); err != nil {
		return nil, err
	}

	// Audit trail (#469). Diff antes/depois do status — operador investiga
	// "quando ticket fechou e por quem" via /audit-trail filtrando por
	// entity_id e action=ticket.status_changed.
	audit.Record(ctx, audit.Entry{
		Action:     "ticket.status_changed",
		EntityType: "ticket",
		EntityID:   t.ID,
		Before:     map[string]any{"status": string(oldStatus)},
		After:      map[string]any{"status": string(newStatus)},
		Metadata: map[string]any{
			"resolved": newStatus == ticket.TicketStatusResolved,
			"closed":   newStatus == ticket.TicketStatusClosed,
		},
	})

	if s.eventBus != nil {
		evt := contracts.TicketStatusChangedEvent{
			Data: contracts.TicketStatusChangedEventPayload{
				TicketID:          t.ID,
				DealID:            t.DealID,
				TenantID:          t.TenantID,
				OldStatus:         string(oldStatus),
				NewStatus:         string(newStatus),
				CustomerAccountID: t.RequesterAccountID,
				AssignedToID:      t.AssignedToID,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue ticket.status_changed event for ticket=%s: %v", t.ID, err)
		}
	}

	return t, nil
}

// Assign atribui (ou reatribui) o ticket a um membro de operações.
// Em todos os caminhos publica ticket.assigned (#450) para que o
// toca-comm broadcast WS + in-app notification + email ao assignee.
//
// Sem o evento, o assignee descobria o ticket apenas ao abrir a lista
// manualmente — SLA de aceite de ticket ficava degradado e o cenário
// J06 BDD ("Diego atribui chamado e Felipe recebe push imediato") era
// impossível de cumprir.
func (s *TicketService) Assign(ctx context.Context, tenantID, id, assigneeID, assigneeName string) (*ticket.Ticket, error) {
	t, err := s.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	oldAssigneeID := t.AssignedToID
	oldStatus := t.Status
	t.AssignedToID = strings.TrimSpace(assigneeID)
	t.AssignedToName = strings.TrimSpace(assigneeName)
	if t.Status == ticket.TicketStatusOpen && t.AssignedToID != "" {
		t.Status = ticket.TicketStatusAssigned
	}

	if err := s.repo.Update(ctx, t); err != nil {
		return nil, err
	}

	// Audit trail (#469). Útil tanto para investigar atribuições erradas
	// quanto para SLA forense ("quem aceitou e quando"). Antes do publish
	// para que mesmo se o bus estiver caído a entry forense exista.
	audit.Record(ctx, audit.Entry{
		Action:     "ticket.assigned",
		EntityType: "ticket",
		EntityID:   t.ID,
		Before: map[string]any{
			"assigned_to_id": oldAssigneeID,
			"status":         string(oldStatus),
		},
		After: map[string]any{
			"assigned_to_id": t.AssignedToID,
			"status":         string(t.Status),
		},
		Metadata: map[string]any{
			"assignee_name": t.AssignedToName,
			"reassignment":  oldAssigneeID != "" && oldAssigneeID != t.AssignedToID,
		},
	})

	// Publica ticket.assigned (#450) — toca-comm subscriber cria in-app
	// notification + WS broadcast no canal pessoal do assignee. Pula se
	// AssignedToID ficou vazio (clear de atribuição) para evitar
	// notificações órfãs.
	if s.eventBus != nil && t.AssignedToID != "" {
		evt := contracts.TicketAssignedEvent{
			Data: contracts.TicketAssignedEventPayload{
				TicketID:          t.ID,
				DealID:            t.DealID,
				TenantID:          t.TenantID,
				OldAssignedToID:   oldAssigneeID,
				AssignedToID:      t.AssignedToID,
				AssignedToName:    t.AssignedToName,
				CustomerAccountID: t.RequesterAccountID,
				Subject:           t.Subject,
				Priority:          string(t.Priority),
			},
		}
		if pubErr := s.eventBus.PublishReliable(ctx, evt); pubErr != nil {
			log.Printf("WARN: failed to enqueue ticket.assigned event for ticket=%s assignee=%s: %v", t.ID, t.AssignedToID, pubErr)
		}
	}

	return t, nil
}

type AddCommentRequest struct {
	AuthorID    string
	AuthorName  string
	AuthorType  string
	Content     string
	Attachments []string
	// Visibility é "public" (default) ou "internal". Notas internas só
	// aparecem para operadores/admins; o portal cliente filtra elas via
	// toca-deal antes de devolver o ticket.
	//
	// Regra de segurança: client não pode marcar como internal — esse
	// guard fica no caller (toca-deal/client-portal handler), nunca aqui.
	Visibility string
	// ClientRequestID é o token de idempotência opcional. Quando
	// presente, AddComment verifica se já existe um comment com o mesmo
	// crid no ticket — se sim, retorna o existente sem criar duplicata
	// nem disparar audit/eventos. Issue #453.
	ClientRequestID string
}

func (s *TicketService) AddComment(ctx context.Context, tenantID, id string, req AddCommentRequest) (*ticket.Comment, error) {
	t, err := s.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.Content) == "" {
		return nil, fmt.Errorf("content is required")
	}

	// Issue #453: idempotência por client_request_id. Quando o caller
	// fornece um crid, escaneamos os comments já existentes no ticket
	// procurando match. Se achar, retorna o existente — sem append,
	// sem Update, sem audit (audit já rolou no POST original).
	//
	// Por que scan in-memory em vez de query SQL? Comments vivem como
	// jsonb embedded no ticket; já temos o ticket carregado pelo
	// GetByID acima. Para tickets com volume típico (<100 comments),
	// o scan é O(n) sobre uma slice que já está no heap — barato.
	// Tickets fora desse perfil são raros e ainda assim um scan é
	// muito mais simples que reshape de schema.
	crid := strings.TrimSpace(req.ClientRequestID)
	if crid != "" {
		for i := range t.Comments {
			if t.Comments[i].ClientRequestID == crid {
				existing := t.Comments[i]
				return &existing, nil
			}
		}
	}

	authorType := strings.TrimSpace(req.AuthorType)
	if authorType == "" {
		authorType = "operator"
	}
	visibility := ticket.CommentVisibility(strings.TrimSpace(req.Visibility))
	if !visibility.IsValid() {
		visibility = ticket.CommentVisibilityPublic
	}
	c := ticket.NewCommentFull(
		strings.TrimSpace(req.AuthorID),
		strings.TrimSpace(req.AuthorName),
		authorType,
		strings.TrimSpace(req.Content),
		req.Attachments,
		visibility,
		crid,
	)
	t.Comments = append(t.Comments, c)

	if err := s.repo.Update(ctx, t); err != nil {
		return nil, err
	}

	// Audit trail (#469). Conteúdo do comentário NÃO é gravado (LGPD —
	// audit.events fica 5y, e content pode ter PII). Apenas metadata
	// suficiente para reconstituir contexto:
	//   - author_id / author_type → who
	//   - visibility → guard de privacy (J06)
	//   - attachments.count → indica se houve upload sem expor URLs
	audit.Record(ctx, audit.Entry{
		Action:     "ticket.comment_added",
		EntityType: "ticket",
		EntityID:   t.ID,
		After: map[string]any{
			"comment_id":  c.ID,
			"author_id":   c.AuthorID,
			"author_type": c.AuthorType,
			"visibility":  string(c.Visibility),
		},
		Metadata: map[string]any{
			"attachments_count": len(c.Attachments),
			"is_internal":       c.EffectiveVisibility() == ticket.CommentVisibilityInternal,
		},
	})

	if s.eventBus != nil {
		evt := contracts.TicketCommentAddedEvent{
			Data: contracts.TicketCommentAddedEventPayload{
				TicketID:          t.ID,
				DealID:            t.DealID,
				TenantID:          t.TenantID,
				CommentID:         c.ID,
				AuthorID:          c.AuthorID,
				AuthorType:        c.AuthorType,
				CustomerAccountID: t.RequesterAccountID,
				AssignedToID:      t.AssignedToID,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue ticket.comment_added event for ticket=%s comment=%s: %v", t.ID, c.ID, err)
		}
	}

	return &c, nil
}

func (s *TicketService) ListByRequester(ctx context.Context, tenantID, accountID string) ([]*ticket.Ticket, error) {
	if tenantID == "" {
		return nil, fmt.Errorf("tenant_id is required")
	}
	if strings.TrimSpace(accountID) == "" {
		return []*ticket.Ticket{}, nil
	}
	return s.repo.ListByRequester(ctx, tenantID, accountID)
}
