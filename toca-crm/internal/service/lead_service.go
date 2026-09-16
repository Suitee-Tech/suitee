package service

import (
	"strings"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/metrics"
	pkgvalidation "github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/domain"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/toca-crm/internal/repository"
)

// LeadCreatedEvent is published when a new lead is created
type LeadCreatedEvent struct {
	LeadID           string    `json:"lead_id"`
	TenantID         string    `json:"tenant_id"`
	LeadName         string    `json:"name"`
	Email            string    `json:"email"`
	Phone            string    `json:"phone"`
	Source           string    `json:"source"`
	AssignedBrokerID string    `json:"assigned_broker_id"`
	Status           string    `json:"status"`
	Timestamp        time.Time `json:"timestamp"`
}

func (e LeadCreatedEvent) EventID() string {
	return fmt.Sprintf("%s-%s-%d", e.Name(), e.LeadID, time.Now().UnixNano())
}
func (e LeadCreatedEvent) Name() string         { return "lead.created" }
func (e LeadCreatedEvent) Payload() interface{} { return e }

// LeadStatusChangedEvent is published when a lead's status changes
type LeadStatusChangedEvent struct {
	LeadID            string    `json:"lead_id"`
	TenantID          string    `json:"tenant_id"`
	CustomerAccountID string    `json:"customer_account_id"`
	OldStatus         string    `json:"old_status"`
	NewStatus         string    `json:"new_status"`
	Timestamp         time.Time `json:"timestamp"`
}

func (e LeadStatusChangedEvent) EventID() string {
	return fmt.Sprintf("%s-%s-%d", e.Name(), e.LeadID, time.Now().UnixNano())
}
func (e LeadStatusChangedEvent) Name() string         { return "lead.status_changed" }
func (e LeadStatusChangedEvent) Payload() interface{} { return e }

type LeadService struct {
	repo         lead.Repository
	rouletteRepo lead.RouletteRepository
	historyRepo  lead.RouletteHistoryRepository
	brokerRepo   broker.Repository
	eventBus     events.EventBus
	db           *database.PostgresDB // NOVO

	// propertyClient é wirado via WithPropertyClient — opcional, usado
	// apenas pelo MatchProperties (#415). Quando nil, o handler de
	// matched-properties responde "lookup client not configured" e a
	// rota continua respondendo 500 com mensagem clara.
	propertyClient propertyLookup
	calendarClient *clients.CalendarClient
	commClient     *clients.CommClient

	// crossRepo reads core.partnerships to resolve which partner companies
	// the caller shares leads with. Wired via WithCrossRepo — optional; when
	// nil, SharedLeadsForCompany returns an error instead of panicking.
	crossRepo crossPartnershipLookup

	bootstrapping map[string]bool // tenantID -> running
}

// crossPartnershipLookup is the subset of repository.CrossTenantRepository the
// lead service needs. Declared as an interface here so tests can inject a fake
// without importing the repository package.
type crossPartnershipLookup interface {
	ActivePartnershipsForCompany(ctx context.Context, companyID string) ([]*repository.PartnershipSharing, error)
}

// WithCrossRepo wires the cross-schema partnership lookup used by
// SharedLeadsForCompany. Kept as a setter to mirror WithPropertyClient — no
// init-time cycle and a stub can be injected for tests.
func (s *LeadService) WithCrossRepo(c crossPartnershipLookup) *LeadService {
	s.crossRepo = c
	return s
}

// WithPropertyClient wires the CoreClient-backed property lookup used
// by MatchProperties. Kept as a setter to mirror SetCommClient pattern
// in financial — no init-time cycle and a stub can be injected for tests.
func (s *LeadService) WithPropertyClient(c propertyLookup) *LeadService {
	s.propertyClient = c
	return s
}

// WithCalendarClient wires the calendar service client used to sync the
// lead visit as a real event in the broker's agenda.
func (s *LeadService) WithCalendarClient(c *clients.CalendarClient) *LeadService {
	s.calendarClient = c
	return s
}

// WithCommClient wires the messaging client used to open a direct chat
// channel between the client and the broker.
func (s *LeadService) WithCommClient(c *clients.CommClient) *LeadService {
	s.commClient = c
	return s
}

// EnsureDirectChannel abre (acha ou cria) um canal direto de chat entre o
// cliente e o corretor do lead. Retorna o id do canal.
func (s *LeadService) EnsureDirectChannel(ctx context.Context, leadID string) (string, error) {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil {
		return "", err
	}
	if l == nil {
		return "", fmt.Errorf("lead not found")
	}
	if s.commClient == nil {
		return "", fmt.Errorf("messaging not configured")
	}
	if l.AssignedBrokerID == "" {
		return "", fmt.Errorf("lead has no assigned broker")
	}
	// O cliente pode ter mais de uma identidade de conta (conta OTP/sub e a
	// conta do invite/portal). Incluímos AMBAS como participantes (dedupe) para
	// o canal funcionar independentemente de qual conta o portal resolve
	// (lista de canais / envio / recebimento).
	clientAccountID, _ := pkgcontext.GetAccountID(ctx)
	participants := []string{l.AssignedBrokerID}
	seen := map[string]bool{l.AssignedBrokerID: true}
	add := func(id string) {
		if id == "" || seen[id] {
			return
		}
		seen[id] = true
		participants = append(participants, id)
	}
	add(clientAccountID)
	add(l.AccountID)
	if len(participants) == 1 {
		return "", fmt.Errorf("lead has no client account")
	}
	tid, _ := domain.NewTenantID(l.TenantID)
	ch, err := s.commClient.EnsureDirectChannel(ctx, clients.EnsureChannelRequest{
		TenantID:     tid,
		DealID:       "",
		Name:         fmt.Sprintf("Conversa com %s", l.Name),
		Participants: participants,
	})
	if err != nil {
		return "", err
	}
	if ch == nil {
		return "", fmt.Errorf("channel not created")
	}
	return ch.ID, nil
}

func (s *LeadService) publishAsync(_ context.Context, evt events.Event) {
	if s.eventBus == nil || evt == nil {
		return
	}
	// Usa um contexto de fundo (não o da request) — o handler HTTP retorna
	// imediatamente e cancela o ctx da request, o que fazia o publish falhar
	// com "context canceled" (o evento nunca chegava ao bus → sem e-mail).
	go func() {
		backgroundCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := s.eventBus.PublishReliable(backgroundCtx, evt); err != nil {
			log.Printf("WARN: failed to enqueue %s event: %v", evt.Name(), err)
		}
	}()
}

func NewLeadService(
	repo lead.Repository,
	rouletteRepo lead.RouletteRepository,
	historyRepo lead.RouletteHistoryRepository,
	brokerRepo broker.Repository,
	eventBus events.EventBus,
	db *database.PostgresDB,
) *LeadService {
	return &LeadService{
		repo:          repo,
		rouletteRepo:  rouletteRepo,
		historyRepo:   historyRepo,
		brokerRepo:    brokerRepo,
		eventBus:      eventBus,
		db:            db,
		bootstrapping: map[string]bool{},
	}
}

func clientRoleFromPartyRole(role string, dealType string) (lead.ClientRole, bool) {
	switch role {
	case "owner":
		return lead.ClientRoleOwner, true
	case "buyer":
		return lead.ClientRoleBuyer, true
	case "tenant":
		return lead.ClientRoleTenant, true
	case "guarantor":
		return lead.ClientRoleGuarantor, true
	}
	if dealType == "SALE" || dealType == "sale" {
		return lead.ClientRoleBuyer, true
	}
	if dealType == "RENT" || dealType == "rent" {
		return lead.ClientRoleTenant, true
	}
	return "", false
}

// HandlePropertyCapturedConvert é o subscriber de property.captured (#409).
// Quando toca-core registra captação de imóvel com owner_lead_id, promove
// o lead automaticamente para cliente com role=owner. Sem isso, o gestor
// tinha que abrir o lead manualmente e clicar "Converter para Cliente" —
// duplicava trabalho e deixava captações sem cliente vinculado quando
// esquecido.
//
// Idempotente: se o lead já é cliente (IsClient=true) ou já está com
// status CONVERTED, a função não-op (apenas log). Skip também quando
// owner_lead_id vazio (auto-captação por broker sem proprietário ainda
// cadastrado — caso legítimo do BDD J01).
func (s *LeadService) HandlePropertyCapturedConvert(ctx context.Context, event events.Event) error {
	payload := event.Payload()

	var p contracts.PropertyCapturedEventPayload
	switch v := payload.(type) {
	case contracts.PropertyCapturedEventPayload:
		p = v
	case map[string]interface{}:
		b, err := json.Marshal(v)
		if err != nil {
			return nil
		}
		_ = json.Unmarshal(b, &p)
	default:
		b, err := json.Marshal(payload)
		if err != nil {
			return nil
		}
		_ = json.Unmarshal(b, &p)
	}

	if p.OwnerLeadID == "" || p.PropertyID == "" || p.TenantID == "" {
		// Sem owner identificado: caso da captação direta por broker.
		// Frontend pode cadastrar o owner depois e disparar o convert
		// manualmente via /leads/:id/convert.
		return nil
	}

	l, err := s.repo.GetByID(ctx, p.OwnerLeadID)
	if err != nil || l == nil {
		// Lead pode não existir ainda (race com o cadastro) ou ter sido
		// deletado. Não falha o handler — RabbitMQ acabaria re-entregando
		// indefinidamente.
		log.Printf("WARN: HandlePropertyCapturedConvert: owner lead %s not found for property %s: %v",
			p.OwnerLeadID, p.PropertyID, err)
		return nil
	}

	// Already client? Pode ter sido convertido manualmente ou por outro
	// path (contract.signed). Idempotência: pula sem erro.
	if l.IsClient || l.Status == lead.LeadStatusConverted {
		return nil
	}

	// Lead pode ter sido criado sem tenant_id (caso legacy do J01) — usa
	// o tenant do evento para garantir consistência.
	if l.TenantID == "" && p.TenantID != "" {
		l.TenantID = p.TenantID
	}

	// Persistir a vinculação captação→imóvel no lead para que o histórico
	// futuro saiba qual property motivou a conversão.
	l.CaptacaoPropertyID = p.PropertyID
	l.ConvertToClient(lead.ClientRoleOwner, "")

	if err := s.Update(ctx, l); err != nil {
		// Erro de update propaga para o broker retentar — distinct do
		// "lead não existe" acima que é terminal.
		return fmt.Errorf("HandlePropertyCapturedConvert: update lead %s: %w", l.ID, err)
	}

	audit.Record(ctx, audit.Entry{
		Action:     "lead.converted_to_client",
		EntityType: "lead",
		EntityID:   l.ID,
		After: map[string]any{
			"status":      string(l.Status),
			"is_client":   true,
			"role":        string(lead.ClientRoleOwner),
			"property_id": p.PropertyID,
		},
		Metadata: map[string]any{
			"source":            "property.captured",
			"capturing_brokers": p.CapturingBrokerIDs,
		},
	})

	return nil
}

func (s *LeadService) HandleDealContractSignedConvert(ctx context.Context, event events.Event) error {
	payload := event.Payload()

	var p contracts.ContractSignedEventPayload
	switch v := payload.(type) {
	case contracts.ContractSignedEventPayload:
		p = v
	case map[string]interface{}:
		b, err := json.Marshal(v)
		if err != nil {
			return nil
		}
		_ = json.Unmarshal(b, &p)
	default:
		b, err := json.Marshal(payload)
		if err != nil {
			return nil
		}
		_ = json.Unmarshal(b, &p)
	}

	if p.ContractID == "" || p.TenantID == "" {
		return nil
	}

	parties := p.Parties
	if len(parties) == 0 && p.CustomerID != "" {
		parties = []contracts.PartyPayload{{
			LeadID: p.CustomerID,
			Role:   "",
		}}
	}

	for _, party := range parties {
		leadID := party.LeadID
		if leadID == "" {
			continue
		}
		role, ok := clientRoleFromPartyRole(party.Role, p.Type)
		if !ok {
			continue
		}
		l, err := s.repo.GetByID(ctx, leadID)
		if err != nil || l == nil {
			continue
		}
		if l.TenantID == "" && p.TenantID != "" {
			l.TenantID = p.TenantID
		}
		l.ConvertToClient(role, p.ContractID)
		_ = s.Update(ctx, l)
	}
	return nil
}

func (s *LeadService) Create(ctx context.Context, l *lead.Lead) error {
	if l.Phone != "" {
		normalized, err := pkgvalidation.NormalizeBRPhone(l.Phone)
		if err != nil {
			return fmt.Errorf("invalid phone: %w", err)
		}
		l.Phone = normalized
	}
	assignedChannels := []string{}
	if l.AssignedBrokerID != "" && s.rouletteRepo != nil && l.TenantID != "" {
		cfgCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		if cfg, _ := s.rouletteRepo.GetConfig(cfgCtx, l.TenantID); cfg != nil {
			for _, ch := range cfg.NotifChannels {
				if ch.Enabled {
					assignedChannels = append(assignedChannels, ch.Name)
				}
			}
		}
	}
	// recordLeadCreatedAudit é fechado por path do método (outbox vs direto).
	// Mantém o audit fora da TX para não bloquear o commit caso o INSERT em
	// audit.events demore — Record() é fire-and-forget e a falha é loggada.
	recordLeadCreatedAudit := func() {
		audit.Record(ctx, audit.Entry{
			Action:     "lead.created",
			EntityType: "lead",
			EntityID:   l.ID,
			After: audit.Snapshot(l,
				"id", "tenant_id", "name", "email", "phone",
				"status", "source", "role", "assigned_broker_id",
			),
			Metadata: map[string]any{
				"source":   string(l.Source),
				"role":     string(l.Role),
				"assigned": l.AssignedBrokerID != "",
			},
		})
	}
	_, useOutbox := s.eventBus.(*events.RabbitMQEventBus)
	if useOutbox && s.db != nil {
		if err := s.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
			if l.ID == "" {
				return fmt.Errorf("lead ID is required")
			}
			if l.TenantID == "" {
				return fmt.Errorf("tenant ID is required")
			}

			metadata, _ := json.Marshal(l)
			if err := tx.QueryRowContext(ctx, `INSERT INTO crm.leads (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`, l.ID, l.TenantID, string(metadata)).Scan(&l.CreatedAt); err != nil {
				return err
			}
			l.UpdatedAt = l.CreatedAt

			evt := LeadCreatedEvent{
				LeadID:           l.ID,
				TenantID:         l.TenantID,
				LeadName:         l.Name,
				Email:            l.Email,
				Phone:            l.Phone,
				Source:           string(l.Source),
				AssignedBrokerID: l.AssignedBrokerID,
				Status:           string(l.Status),
				Timestamp:        time.Now(),
			}
			payloadBytes, err := json.Marshal(evt.Payload())
			if err != nil {
				return err
			}

			var tid interface{} = nil
			if l.TenantID != "" {
				tid = l.TenantID
			}
			var msgID string
			if err := tx.QueryRowContext(ctx, `
				INSERT INTO events.outbox_events (tenant_id, event_name, payload, status)
				VALUES ($1, $2, $3, 'PENDING')
				RETURNING id
			`, tid, evt.Name(), string(payloadBytes)).Scan(&msgID); err != nil {
				return err
			}

			if l.AssignedBrokerID != "" {
				if len(assignedChannels) > 0 {
					assignedEvt := LeadAssignedEvent{
						LeadID:   l.ID,
						TenantID: l.TenantID,
						BrokerID: l.AssignedBrokerID,
						Channels: assignedChannels,
					}
					assignedPayload, err := json.Marshal(assignedEvt.Payload())
					if err != nil {
						return err
					}
					if err := tx.QueryRowContext(ctx, `
						INSERT INTO events.outbox_events (tenant_id, event_name, payload, status)
						VALUES ($1, $2, $3, 'PENDING')
						RETURNING id
					`, tid, assignedEvt.Name(), string(assignedPayload)).Scan(&msgID); err != nil {
						return err
					}
				}
			}

			return nil
		}); err != nil {
			return err
		}
		recordLeadCreatedAudit()
		return nil
	}

	if err := s.repo.Create(ctx, l); err != nil {
		return err
	}

	evt := LeadCreatedEvent{
		LeadID:           l.ID,
		TenantID:         l.TenantID,
		LeadName:         l.Name,
		Email:            l.Email,
		Phone:            l.Phone,
		Source:           string(l.Source),
		AssignedBrokerID: l.AssignedBrokerID,
		Status:           string(l.Status),
		Timestamp:        time.Now(),
	}
	s.publishAsync(ctx, evt)
	recordLeadCreatedAudit()
	return nil
}

func (s *LeadService) GetByID(ctx context.Context, id string) (*lead.Lead, error) {
	return s.repo.GetByID(ctx, id)
}

// RegisterFirstContact — corretor marca o primeiro contato com o lead.
// Idempotente: chamadas subsequentes não sobrescrevem o timestamp.
// Status transita para CONTACTED quando ainda em NEW/PENDING_ACCEPTANCE.
// Issue #427.
//
// Retorna (lead, true) quando registrou pela primeira vez, (lead, false)
// quando já estava registrado (caller usa pra decidir toast feedback).
func (s *LeadService) RegisterFirstContact(ctx context.Context, leadID string) (*lead.Lead, bool, error) {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil {
		return nil, false, err
	}
	if l == nil {
		return nil, false, fmt.Errorf("lead not found")
	}
	now := time.Now()
	changed := l.MarkFirstContact(now)
	if !changed {
		return l, false, nil
	}
	if err := s.repo.Update(ctx, l); err != nil {
		return nil, false, err
	}
	// Publish event para downstream — UI atualiza, métricas registram
	// o lead como "contatado dentro do SLA". Não é fatal se falhar.
	if s.eventBus != nil {
		evt := LeadFirstContactRegisteredEvent{
			LeadID:           l.ID,
			TenantID:         l.TenantID,
			AssignedBrokerID: l.AssignedBrokerID,
			ContactedAt:      now.UTC().Format(time.RFC3339),
		}
		s.publishAsync(ctx, evt)
	}
	return l, true, nil
}

// LeadFirstContactRegisteredEvent — disparado quando o corretor marca
// o primeiro contato. Outros services consomem para zerar contadores
// de SLA, atualizar dashboards etc.
type LeadFirstContactRegisteredEvent struct {
	LeadID           string `json:"lead_id"`
	TenantID         string `json:"tenant_id"`
	AssignedBrokerID string `json:"assigned_broker_id,omitempty"`
	ContactedAt      string `json:"contacted_at"`
}

func (e LeadFirstContactRegisteredEvent) EventID() string      { return e.LeadID + ":fc_registered" }
func (e LeadFirstContactRegisteredEvent) Name() string         { return "lead.first_contact_registered" }
func (e LeadFirstContactRegisteredEvent) Payload() interface{} { return e }

func (s *LeadService) GetByEmail(ctx context.Context, tenantID, email string) (*lead.Lead, error) {
	return s.repo.GetByEmail(ctx, tenantID, email)
}

func (s *LeadService) GetByPhone(ctx context.Context, tenantID, phone string) (*lead.Lead, error) {
	return s.repo.GetByPhone(ctx, tenantID, phone)
}

func (s *LeadService) GetByDisplayID(ctx context.Context, tenantID, displayID string) (*lead.Lead, error) {
	return s.repo.GetByDisplayID(ctx, tenantID, displayID)
}

func (s *LeadService) UpdatePreservingAssignment(ctx context.Context, l *lead.Lead, preserveAssignedBroker bool) error {
	if !preserveAssignedBroker || l == nil || l.ID == "" {
		return s.Update(ctx, l)
	}

	current, err := s.repo.GetByID(ctx, l.ID)
	if err == nil && current != nil {
		if l.AssignedBrokerID == "" && current.AssignedBrokerID != "" {
			l.AssignedBrokerID = current.AssignedBrokerID
		}
	}

	return s.Update(ctx, l)
}

func (s *LeadService) Patch(ctx context.Context, leadID, tenantID string, expected *lead.LeadExpectedVersion, updates map[string]interface{}) (*lead.Lead, bool, error) {
	if raw, present := updates["Phone"]; present {
		if rawStr, isStr := raw.(string); isStr && rawStr != "" {
			normalized, err := pkgvalidation.NormalizeBRPhone(rawStr)
			if err != nil {
				return nil, false, fmt.Errorf("invalid phone: %w", err)
			}
			updates["Phone"] = normalized
		}
	}
	existing, _ := s.repo.GetByID(ctx, leadID)
	updated, ok, err := s.repo.Patch(ctx, leadID, tenantID, expected, updates)
	if err != nil || !ok || updated == nil {
		return updated, ok, err
	}

	if s.eventBus != nil {
		if existing != nil {
			if existing.AssignedBrokerID != updated.AssignedBrokerID && updated.AssignedBrokerID != "" {
				channels := []string{}
				if cfg, _ := s.rouletteRepo.GetConfig(ctx, tenantID); cfg != nil {
					for _, ch := range cfg.NotifChannels {
						if ch.Enabled {
							channels = append(channels, ch.Name)
						}
					}
				}
				s.publishAsync(ctx, LeadAssignedEvent{
					LeadID:   leadID,
					TenantID: tenantID,
					BrokerID: updated.AssignedBrokerID,
					Channels: channels,
				})
			}

			if existing.Status != updated.Status {
				metrics.IncLeadStatusChanged(string(existing.Status), string(updated.Status))
				s.publishAsync(ctx, LeadStatusChangedEvent{
					LeadID:            leadID,
					TenantID:          tenantID,
					CustomerAccountID: updated.AccountID,
					OldStatus:         string(existing.Status),
					NewStatus:         string(updated.Status),
					Timestamp:         time.Now(),
				})
			}
		}
	}

	// Audit trail (#467). Action específico para mudança de status (mais
	// importante para forense), senão genérico. Existing pode ser nil se
	// o lead foi criado em janela de race entre os SELECTs — nesse caso
	// só registra o After.
	auditAction := "lead.updated"
	if existing != nil && existing.Status != updated.Status {
		auditAction = "lead.status_changed"
	}
	auditFields := []string{
		"name", "email", "phone", "status", "role", "assigned_broker_id",
	}
	var beforeSnap map[string]any
	if existing != nil {
		beforeSnap = audit.Snapshot(existing, auditFields...)
	}
	audit.Record(ctx, audit.Entry{
		Action:     auditAction,
		EntityType: "lead",
		EntityID:   leadID,
		Before:     beforeSnap,
		After:      audit.Snapshot(updated, auditFields...),
		Metadata: map[string]any{
			"via": "patch",
		},
	})

	return updated, ok, nil
}

func (s *LeadService) Update(ctx context.Context, l *lead.Lead) error {
	// Get existing lead to detect status changes + capture before snapshot
	// para o audit.events. Se a leitura falhar (lead novo ou DB flaky),
	// seguimos o caminho de update direto — degradação aceitável, o repo
	// abaixo é a fonte de verdade.
	existing, err := s.repo.GetByID(ctx, l.ID)
	if err != nil {
		if updErr := s.repo.Update(ctx, l); updErr != nil {
			return updErr
		}
		// Sem before disponível — audit registra apenas o estado novo.
		audit.Record(ctx, audit.Entry{
			Action:     "lead.updated",
			EntityType: "lead",
			EntityID:   l.ID,
			After: audit.Snapshot(l,
				"id", "name", "email", "phone", "status", "role",
				"assigned_broker_id",
			),
		})
		return nil
	}

	if err := s.repo.Update(ctx, l); err != nil {
		return err
	}

	// Publish lead.assigned event if broker changed
	if s.eventBus != nil && existing.AssignedBrokerID != l.AssignedBrokerID && l.AssignedBrokerID != "" {
		// Try to load roulette config to see which channels to notify
		channels := []string{}
		if cfg, _ := s.rouletteRepo.GetConfig(ctx, l.TenantID); cfg != nil {
			for _, ch := range cfg.NotifChannels {
				if ch.Enabled {
					channels = append(channels, ch.Name)
				}
			}
		}

		s.publishAsync(ctx, LeadAssignedEvent{
			LeadID:   l.ID,
			TenantID: l.TenantID,
			BrokerID: l.AssignedBrokerID,
			Channels: channels,
		})
	}

	// Publish lead.status_changed event if status changed
	if s.eventBus != nil && existing.Status != l.Status {
		metrics.IncLeadStatusChanged(string(existing.Status), string(l.Status))
		evt := LeadStatusChangedEvent{
			LeadID:            l.ID,
			TenantID:          l.TenantID,
			CustomerAccountID: l.AccountID,
			OldStatus:         string(existing.Status),
			NewStatus:         string(l.Status),
			Timestamp:         time.Now(),
		}
		s.publishAsync(ctx, evt)
	}

	// Catch-all lead.updated: fires whenever any user-visible field changes
	// (name/email/phone/role). Lets downstream services that snapshot
	// lead labels (toca-deal contract titles, toca-financial fiscal records,
	// toca-portal client cache) refresh their projections so they don't drift
	// from the canonical lead record kept here.
	if s.eventBus != nil && leadVisibleFieldsChanged(existing, l) {
		s.publishAsync(ctx, contracts.LeadUpdatedEvent{
			Data: contracts.LeadUpdatedEventPayload{
				LeadID:    l.ID,
				TenantID:  l.TenantID,
				Name:      l.Name,
				Email:     l.Email,
				Phone:     l.Phone,
				Role:      string(l.Role),
				UpdatedAt: time.Now().UTC().Format(time.RFC3339),
			},
		})
	}

	// Audit trail (#467). Action específico quando muda status, senão um
	// genérico lead.updated. Diff é calculado depois para reduzir payload.
	auditAction := "lead.updated"
	if existing.Status != l.Status {
		auditAction = "lead.status_changed"
	}
	auditFields := []string{
		"name", "email", "phone", "status", "role", "assigned_broker_id",
	}
	beforeSnap := audit.Snapshot(existing, auditFields...)
	afterSnap := audit.Snapshot(l, auditFields...)
	audit.Record(ctx, audit.Entry{
		Action:     auditAction,
		EntityType: "lead",
		EntityID:   l.ID,
		Before:     beforeSnap,
		After:      afterSnap,
		Metadata: map[string]any{
			"status_changed":     existing.Status != l.Status,
			"assignment_changed": existing.AssignedBrokerID != l.AssignedBrokerID,
		},
	})

	return nil
}

// leadVisibleFieldsChanged reports whether any of the fields that downstream
// projections care about have changed between the persisted and incoming
// lead. Status/assignment changes have their own events and are excluded.
func leadVisibleFieldsChanged(existing, incoming *lead.Lead) bool {
	if existing == nil || incoming == nil {
		return false
	}
	return existing.Name != incoming.Name ||
		existing.Email != incoming.Email ||
		existing.Phone != incoming.Phone ||
		existing.Role != incoming.Role
}

func (s *LeadService) Delete(ctx context.Context, id string) error {
	// Snapshot antes do delete para o audit ter contexto de quem foi
	// removido — sem isso "lead.deleted" no audit trail seria opaco
	// (operadora investigando incidente teria que cruzar com backup).
	var beforeSnap map[string]any
	if existing, err := s.repo.GetByID(ctx, id); err == nil && existing != nil {
		beforeSnap = audit.Snapshot(existing,
			"id", "tenant_id", "name", "email", "phone", "status",
			"role", "assigned_broker_id",
		)
	}
	if err := s.repo.Delete(ctx, id); err != nil {
		return err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "lead.deleted",
		EntityType: "lead",
		EntityID:   id,
		Before:     beforeSnap,
	})
	return nil
}

func (s *LeadService) List(ctx context.Context, tenantID string, filter lead.LeadFilter) ([]*lead.Lead, int64, error) {
	return s.repo.List(ctx, tenantID, filter)
}

// SharedLead wraps a privacy-projected lead exposed through the partner
// shared-content feature with the partnership it came from. SourceCompanyID is
// the counterpart (owner) tenant; SourceCompanyName is best-effort — toca-crm
// has no cross-company name lookup, so it is left empty (the frontend resolves
// the label from the company directory it already loads).
type SharedLead struct {
	Lead              *lead.Lead `json:"lead"`
	PartnershipID     string     `json:"partnership_id"`
	SourceCompanyID   string     `json:"source_company_id"`
	SourceCompanyName string     `json:"source_company_name,omitempty"`
}

// SharedLeadsForCompany aggregates the leads shared with the caller across
// EVERY active partnership that grants the `leads` view scope. For each such
// partnership it lists the counterpart company's opted-in leads
// (PartnershipShared=true) and projects each one for partner consumption
// (LGPD — see lead.ProjectLeadForPartner). A repository error on one
// partnership's listing aborts the call.
//
// Mirrors toca-core PartnershipService.AllSharedPropertiesForCompany.
func (s *LeadService) SharedLeadsForCompany(ctx context.Context, callerTenantID string) ([]SharedLead, error) {
	if callerTenantID == "" {
		return nil, fmt.Errorf("access denied")
	}
	if s.crossRepo == nil {
		return nil, fmt.Errorf("partnership lookup not configured")
	}

	partnerships, err := s.crossRepo.ActivePartnershipsForCompany(ctx, callerTenantID)
	if err != nil {
		return nil, err
	}

	seen := make(map[string]struct{})
	out := make([]SharedLead, 0)

	for _, p := range partnerships {
		if p == nil || p.Status != "active" {
			continue
		}
		if _, dup := seen[p.ID]; dup {
			continue
		}
		seen[p.ID] = struct{}{}

		// Only partnerships that grant the leads/view scope expose leads.
		if !p.HasPermission("leads", "view") {
			continue
		}
		ownerTenantID := p.Counterpart(callerTenantID)
		if ownerTenantID == "" {
			continue
		}

		leads, err := s.repo.ListSharedForPartner(ctx, ownerTenantID)
		if err != nil {
			return nil, err
		}
		for _, l := range leads {
			out = append(out, SharedLead{
				Lead:            lead.ProjectLeadForPartner(l, p.Sharing.ShareOwnerContact),
				PartnershipID:   p.ID,
				SourceCompanyID: ownerTenantID,
				// SourceCompanyName intentionally empty — see type doc.
			})
		}
	}

	return out, nil
}

// Disqualify marca o lead como DISQUALIFIED com um motivo obrigatório
// (#429). Diferente de uma troca de status genérica: registra o motivo
// no histórico do lead e emite o audit lead.disqualified — o evento que
// uma investigação de incidente (J10) procura. Idempotente: lead já
// desqualificado é devolvido sem reprocessar.
func (s *LeadService) Disqualify(ctx context.Context, leadID, reason, actor string) (*lead.Lead, error) {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil {
		return nil, err
	}
	if l == nil {
		return nil, fmt.Errorf("lead not found")
	}
	if l.Status == lead.LeadStatusDisqualified {
		return l, nil // idempotente — já desqualificado
	}

	oldStatus := l.Status
	before := audit.Snapshot(l, "id", "name", "status", "assigned_broker_id")
	l.Status = lead.LeadStatusDisqualified
	l.AddHistory(lead.LeadActionDisqualified, actor, reason, &oldStatus, &l.Status)

	if err := s.repo.Update(ctx, l); err != nil {
		return nil, err
	}

	// Notifica downstream da mudança de status (mesma rota do Update).
	if s.eventBus != nil {
		s.publishAsync(ctx, LeadStatusChangedEvent{
			LeadID:            l.ID,
			TenantID:          l.TenantID,
			CustomerAccountID: l.AccountID,
			OldStatus:         string(oldStatus),
			NewStatus:         string(l.Status),
			Timestamp:         time.Now(),
		})
	}

	// Audit dedicado: ação lead.disqualified carrega o motivo no
	// metadata — é o que a timeline de incidente do /audit-trail mostra.
	audit.Record(ctx, audit.Entry{
		Action:     "lead.disqualified",
		EntityType: "lead",
		EntityID:   l.ID,
		Before:     before,
		After:      audit.Snapshot(l, "id", "name", "status", "assigned_broker_id"),
		Metadata:   map[string]any{"reason": reason},
	})

	return l, nil
}

func (s *LeadService) GetStats(ctx context.Context, tenantID string, brokerID string) (int64, map[string]int64, float64, error) {
	return s.repo.GetStats(ctx, tenantID, brokerID)
}

// ClientInvitedEvent is published when a client is invited to the portal
type ClientInvitedEvent struct {
	Email      string `json:"email"`
	ClientName string `json:"name"`
	Phone      string `json:"phone"`
	AccountID  string `json:"account_id"`
	TenantID   string `json:"tenant_id"`
}

func (e ClientInvitedEvent) EventID() string {
	return fmt.Sprintf("%s-%s-%d", e.Name(), e.Email, time.Now().UnixNano())
}
func (e ClientInvitedEvent) Name() string         { return "auth.client.invited" }
func (e ClientInvitedEvent) Payload() interface{} { return e }

// ClientVisitRequestedEvent é publicado quando o cliente solicita uma visita.
type ClientVisitRequestedEvent struct {
	LeadID        string `json:"lead_id"`
	BrokerID      string `json:"broker_id"`
	TenantID      string `json:"tenant_id"`
	ClientName    string `json:"client_name"`
	ClientEmail   string `json:"client_email"`
	PropertyID    string `json:"property_id"`
	Date          string `json:"date"`
	Time          string `json:"time"`
	AppointmentID string `json:"appointment_id"`
}

func (e ClientVisitRequestedEvent) EventID() string { return fmt.Sprintf("%s-%s-%s", e.Name(), e.LeadID, e.Date+ " "+ e.Time) }
func (e ClientVisitRequestedEvent) Name() string         { return "client.visit.requested" }
func (e ClientVisitRequestedEvent) Payload() interface{} { return e }

// ClientVisitConfirmedEvent é publicado quando o corretor confirma a visita.
type ClientVisitConfirmedEvent struct {
	LeadID     string `json:"lead_id"`
	BrokerID   string `json:"broker_id"`
	TenantID   string `json:"tenant_id"`
	ClientEmail string `json:"client_email"`
	Date       string `json:"date"`
	Time       string `json:"time"`
}
func (e ClientVisitConfirmedEvent) EventID() string { return fmt.Sprintf("%s-%s", e.Name(), e.LeadID) }
func (e ClientVisitConfirmedEvent) Name() string         { return "client.visit.confirmed" }
func (e ClientVisitConfirmedEvent) Payload() interface{} { return e }

func (s *LeadService) InviteClient(ctx context.Context, id string) error {
	l, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if l == nil {
		return fmt.Errorf("lead not found")
	}

	if l.Email == "" {
		return fmt.Errorf("lead must have an email to be invited")
	}

	authBaseURL := os.Getenv("AUTH_SERVICE_URL")
	internalKey := os.Getenv("INTERNAL_API_KEY")
	if authBaseURL == "" {
		return fmt.Errorf("AUTH_SERVICE_URL not configured")
	}
	if internalKey == "" {
		return fmt.Errorf("INTERNAL_API_KEY not configured")
	}
	authURL := authBaseURL + "/api/v1/auth/internal/accounts/ensure-client"

	payload := map[string]string{
		"email":     l.Email,
		"name":      l.Name,
		"phone":     l.Phone,
		"tenant_id": l.TenantID,
	}
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, authURL, bytes.NewReader(payloadBytes))
	if err != nil {
		return fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Key", internalKey)

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to call auth service: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		if len(body) > 0 {
			return fmt.Errorf("auth service returned status: %d: %s", resp.StatusCode, string(body))
		}
		return fmt.Errorf("auth service returned status: %d", resp.StatusCode)
	}

	var authResp struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
		Data    struct {
			AccountID string `json:"account_id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&authResp); err != nil {
		return fmt.Errorf("failed to decode auth response: %w", err)
	}

	if !authResp.Success {
		if authResp.Message != "" {
			return fmt.Errorf("failed to ensure client account: %s", authResp.Message)
		}
		return fmt.Errorf("failed to ensure client account")
	}
	if authResp.Data.AccountID == "" {
		return fmt.Errorf("auth service did not return an account_id")
	}

	l.AccountID = authResp.Data.AccountID
	if err := s.repo.Update(ctx, l); err != nil {
		return fmt.Errorf("failed to update lead with account_id: %w", err)
	}

	if s.eventBus != nil {
		evt := ClientInvitedEvent{
			Email:      l.Email,
			ClientName: l.Name,
			Phone:      l.Phone,
			AccountID:  l.AccountID,
			TenantID:   l.TenantID,
		}
		s.publishAsync(ctx, evt)
	}

	return nil
}

// ClientPortalOverviewLead é o payload do GET /client-portal/overview.
// Para um cliente convidado (account_id), devolve o(s) lead(s) ligado(s) e,
// quando houver preferências de busca, os imóveis recomendados (match #415).
type ClientPortalOverviewLead struct {
	ID                    string             `json:"id"`
	Name                  string             `json:"name"`
	Email                 string             `json:"email"`
	Phone                 string             `json:"phone"`
	Interest              *lead.LeadProperty `json:"interest,omitempty"`
	HasPreferences        bool               `json:"has_preferences"`
	RecommendedPropertyID string             `json:"recommended_property_id,omitempty"`
	RecommendedProperty   *clients.PropertyDTO `json:"recommended_property,omitempty"`
	BrokerName            string             `json:"broker_name,omitempty"`
	BrokerEmail           string             `json:"broker_email,omitempty"`
	BrokerAvatar          string             `json:"broker_avatar,omitempty"`
	VisitRequest          *lead.VisitRequest `json:"visit_request,omitempty"`
	MatchedProperties     []MatchedProperty  `json:"matched_properties"`
}


// SetRecommendedProperty registra o imóvel recomendado pelo corretor ao lead/cliente.
// RequestLeadVisit registra a solicitação de visita do cliente para o imóvel
// recomendado (lead-scoped; não depende de negócio).
func (s *LeadService) RequestLeadVisit(ctx context.Context, leadID, propertyID, date, time string) error {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil {
		return err
	}
	if l == nil {
		return fmt.Errorf("lead not found")
	}
	l.VisitRequest = &lead.VisitRequest{PropertyID: propertyID, Date: date, Time: time, Status: "Aguardando"}
	// Cria o evento de agenda do corretor (toca-calendar), quando disponível.
	if s.calendarClient != nil {
		if appt, aerr := s.calendarClient.CreateAppointment(ctx, s.buildCalendarVisit(l, propertyID, date, time, "Agendado")); aerr == nil && appt != nil {
			l.VisitRequest.AppointmentID = appt.ID
		}
	}
	if err := s.repo.Update(ctx, l); err != nil {
		return err
	}
	// Notifica o corretor da visita solicitada pelo cliente.
	s.publishAsync(ctx, ClientVisitRequestedEvent{
		LeadID: l.ID, BrokerID: l.AssignedBrokerID, TenantID: l.TenantID,
		ClientName: l.Name, ClientEmail: l.Email, PropertyID: propertyID,
		Date: date, Time: time, AppointmentID: l.VisitRequest.AppointmentID,
	})
	return nil
}

// buildCalendarVisit monta o request de appointment da visita no calendário.
func (s *LeadService) buildCalendarVisit(l *lead.Lead, propertyID, date, time, status string) clients.CreateAppointmentRequest {
	endTime := ""
	if t := strings.Split(time, ":"); len(t) == 2 {
		var h int
		fmt.Sscanf(t[0], "%d", &h)
		endTime = fmt.Sprintf("%02d:%s", (h+1)%24, t[1])
	}
	tid, _ := domain.NewTenantID(l.TenantID)
	return clients.CreateAppointmentRequest{
		TenantID: tid, Title: "Visita", Date: date, Time: time, EndTime: endTime,
		Type: "Visita", Priority: "Media", Client: l.Name, LeadID: l.ID,
		PropertyID: propertyID, Agent: "Portal do Cliente", AgentID: l.AssignedBrokerID,
		Status: status, DealID: "",
	}
}

// UpdateLeadVisit atualiza a data/hora da visita solicitada pelo cliente.
func (s *LeadService) UpdateLeadVisit(ctx context.Context, leadID, date, time string) error {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil { return err }
	if l == nil { return fmt.Errorf("lead not found") }
	if l.VisitRequest == nil { return fmt.Errorf("no visit requested") }
	l.VisitRequest.Date = date
	l.VisitRequest.Time = time
	l.VisitRequest.Status = "Aguardando"
	if s.calendarClient != nil && l.VisitRequest.AppointmentID != "" {
		req := s.buildCalendarVisit(l, l.VisitRequest.PropertyID, date, time, "Agendado")
		if _, uerr := s.calendarClient.UpdateAppointment(ctx, l.VisitRequest.AppointmentID, clients.UpdateAppointmentRequest{
			Date: date, Time: time, EndTime: req.EndTime, Status: "Agendado", Title: "Visita", Type: "Visita", Client: l.Name, LeadID: l.ID, AgentID: l.AssignedBrokerID, PropertyID: l.VisitRequest.PropertyID,
		}); uerr != nil {
			log.Printf("WARN: failed to update visit appointment: %v", uerr)
		}
	}
	return s.repo.Update(ctx, l)
}

// CancelLeadVisit cancela a visita solicitada pelo cliente.
func (s *LeadService) CancelLeadVisit(ctx context.Context, leadID string) error {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil { return err }
	if l == nil { return fmt.Errorf("lead not found") }
	if l.VisitRequest == nil { return fmt.Errorf("no visit requested") }
	l.VisitRequest.Status = "Cancelado"
	if s.calendarClient != nil && l.VisitRequest.AppointmentID != "" {
		_ = s.calendarClient.DeleteAppointment(ctx, l.VisitRequest.AppointmentID)
	}
	return s.repo.Update(ctx, l)
}

// ConfirmLeadVisit confirma a visita (corretor) e notifica o cliente.
func (s *LeadService) ConfirmLeadVisit(ctx context.Context, leadID string) error {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil { return err }
	if l == nil { return fmt.Errorf("lead not found") }
	if l.VisitRequest == nil { return fmt.Errorf("no visit requested") }
	l.VisitRequest.Status = "Confirmado"
	if s.calendarClient != nil && l.VisitRequest.AppointmentID != "" {
		if _, uerr := s.calendarClient.UpdateAppointment(ctx, l.VisitRequest.AppointmentID, clients.UpdateAppointmentRequest{
			Date: l.VisitRequest.Date, Time: l.VisitRequest.Time, Status: "Confirmado", Title: "Visita", Type: "Visita", Client: l.Name, LeadID: l.ID, AgentID: l.AssignedBrokerID, PropertyID: l.VisitRequest.PropertyID,
		}); uerr != nil {
			log.Printf("WARN: failed to confirm visit appointment: %v", uerr)
		}
	}
	if err := s.repo.Update(ctx, l); err != nil { return err }
	s.publishAsync(ctx, ClientVisitConfirmedEvent{
		LeadID: l.ID, BrokerID: l.AssignedBrokerID, TenantID: l.TenantID,
		ClientEmail: l.Email, Date: l.VisitRequest.Date, Time: l.VisitRequest.Time,
	})
	return nil
}

func (s *LeadService) SetRecommendedProperty(ctx context.Context, leadID, propertyID string) error {
	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil {
		return err
	}
	if l == nil {
		return fmt.Errorf("lead not found")
	}
	l.RecommendedPropertyID = propertyID
	// Snapshot do imóvel recomendado (o operador tem token para acessar o core;
	// o cliente no portal não). O overview usa esse snapshot para exibir a
	// sugestão com detalhes.
	if s.propertyClient != nil {
		if prop, perr := s.propertyClient.GetPropertyByID(ctx, propertyID); perr == nil {
			l.RecommendedPropertySnapshot = &lead.RecommendedPropertySnapshot{
				ID: prop.ID, Title: prop.Title, Neighborhood: prop.Neighborhood,
				City: prop.City, State: prop.State, SalePrice: prop.SalePrice,
				RentPrice: prop.RentPrice, ListingType: prop.ListingType, ThumbnailURL: prop.ThumbnailURL,
				MediaImages: prop.MediaImages,
			}
		}
	}
	return s.repo.Update(ctx, l)
}

func (s *LeadService) ClientPortalOverview(ctx context.Context, accountID, email string) ([]ClientPortalOverviewLead, error) {
	leads, err := s.repo.FindByAccountID(ctx, accountID, 20)
	if err != nil {
		return nil, err
	}
	// A identidade do cliente convidado pode divergir entre o account_id
	// (ensure-client) e o usuário do OTP (Supabase). Como fallback robusto,
	// busca também pelo e-mail, que é a identidade estável do lead.
	if len(leads) == 0 && email != "" {
		if eLeads, eErr := s.repo.FindByEmailGlobal(ctx, email, 20); eErr == nil && len(eLeads) > 0 {
			leads = eLeads
		}
	}
	if err != nil {
		return nil, err
	}
	out := make([]ClientPortalOverviewLead, 0, len(leads))
	for _, l := range leads {
		item := ClientPortalOverviewLead{
			ID: l.ID, Name: l.Name, Email: l.Email, Phone: l.Phone,
			Interest:              l.PropertyInterest,
			RecommendedPropertyID: l.RecommendedPropertyID,
			VisitRequest:          l.VisitRequest,
			MatchedProperties:     []MatchedProperty{},
		}
		if l.AssignedBrokerID != "" && s.brokerRepo != nil {
			if b, berr := s.brokerRepo.GetByID(ctx, l.AssignedBrokerID); berr == nil && b != nil {
				item.BrokerName = b.Name
				item.BrokerEmail = b.Email
				item.BrokerAvatar = b.Avatar
			}
		}
		if l.RecommendedPropertyID != "" {
			if l.RecommendedPropertySnapshot != nil {
				recProp := &clients.PropertyDTO{
					ID: l.RecommendedPropertySnapshot.ID, Title: l.RecommendedPropertySnapshot.Title,
					Neighborhood: l.RecommendedPropertySnapshot.Neighborhood, City: l.RecommendedPropertySnapshot.City,
					State: l.RecommendedPropertySnapshot.State, SalePrice: l.RecommendedPropertySnapshot.SalePrice,
					RentPrice: l.RecommendedPropertySnapshot.RentPrice, ListingType: l.RecommendedPropertySnapshot.ListingType,
					ThumbnailURL: l.RecommendedPropertySnapshot.ThumbnailURL,
					MediaImages: l.RecommendedPropertySnapshot.MediaImages,
				}
				// Recomendações antigas podem não ter media_images no snapshot —
				// completa com as fotos do match (se o imóvel estiver entre eles).
				if len(recProp.MediaImages) == 0 && recProp.ThumbnailURL != "" {
					recProp.MediaImages = []string{recProp.ThumbnailURL}
				}
				item.RecommendedProperty = recProp
			} else if s.propertyClient != nil {
				if prop, perr := s.propertyClient.GetPropertyByID(ctx, l.RecommendedPropertyID); perr == nil {
					item.RecommendedProperty = prop
				}
			}
		}
		if l.PropertyInterest != nil && hasAnyPreference(*l.PropertyInterest) {
			item.HasPreferences = true
			if matches, mErr := s.MatchProperties(ctx, l.TenantID, l.ID, 10); mErr == nil {
				item.MatchedProperties = matches
			}
		}
		out = append(out, item)
	}
	return out, nil
}
