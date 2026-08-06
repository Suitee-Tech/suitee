package services

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	"github.com/oginoino/toca/toca-financial/internal/insurer"
)

// ErrInvalidJudicial — dados do processo judicial inconsistentes (ex.:
// número CNJ malformado, status desconhecido). O handler trata como 400.
var ErrInvalidJudicial = errors.New("dados do processo judicial inválidos")

// ErrInvalidGuarantee — dados do acionamento de garantia inconsistentes
// (tipo ou status desconhecido, valor não positivo). Handler trata 400.
var ErrInvalidGuarantee = errors.New("dados do acionamento de garantia inválidos")

type CollectionService struct {
	repo     collection.RepositoryInterface
	eventBus events.EventBus
	// insurer aciona o seguro fiança no acionamento de garantia (#447).
	// Opcional — quando nil, ActivateGuarantee usa insurer.Default()
	// (adaptador manual), então o fluxo nunca trava por integração.
	insurer insurer.Insurer
}

func NewCollectionService(repo collection.RepositoryInterface) *CollectionService {
	return &CollectionService{repo: repo}
}

// WithEventBus wires the publisher used by UpdateStatus. Optional — without
// it the status transitions still happen in storage, just without broadcast.
func (s *CollectionService) WithEventBus(bus events.EventBus) *CollectionService {
	s.eventBus = bus
	return s
}

// WithInsurer injeta o adaptador de seguradora usado por
// ActivateGuarantee (#447). Encadeável; sem ele o serviço cai em
// insurer.Default() (adaptador manual).
func (s *CollectionService) WithInsurer(in insurer.Insurer) *CollectionService {
	s.insurer = in
	return s
}

func (s *CollectionService) Create(ctx context.Context, contractID, debtorID, debtorName, tenantID string, totalDebt float64, daysOverdue int, chargeIDs []string) (*collection.Collection, error) {
	c := collection.New(contractID, debtorID, debtorName, tenantID, totalDebt, daysOverdue, chargeIDs)
	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

// CreateIdempotent cria a collection com proteção ON CONFLICT via
// source_event_id. Usada pelo handler quando o header Idempotency-Key
// está presente (FIN-COM-12).
func (s *CollectionService) CreateIdempotent(ctx context.Context, contractID, debtorID, debtorName, tenantID string, totalDebt float64, daysOverdue int, chargeIDs []string, sourceEventID string) (*collection.Collection, error) {
	c := collection.New(contractID, debtorID, debtorName, tenantID, totalDebt, daysOverdue, chargeIDs)
	c.SourceEventID = sourceEventID
	if err := s.repo.CreateIdempotent(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *CollectionService) GetByID(ctx context.Context, tenantID, id string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}
	return c, nil
}

func (s *CollectionService) Update(ctx context.Context, c *collection.Collection) error {
	return s.repo.Update(ctx, c)
}

// UpdateStatus transitions the Collection between buckets and publishes a
// CollectionEscalatedEvent so cross-service auditors (toca-deal,
// toca-comm) can react. The transition itself is allowed only through
// this method — direct Update() calls remain available for non-status
// edits (totals, actions log) but should not be used to flip Status,
// otherwise the audit chain breaks.
func (s *CollectionService) UpdateStatus(ctx context.Context, tenantID, id string, newStatus collection.Status, escalatedBy string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}
	previous := c.Status
	if previous == newStatus {
		return c, nil // idempotent — no event
	}
	c.Status = newStatus
	c.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "collection.escalated",
		EntityType: "Collection",
		EntityID:   c.ID,
		Before:     map[string]any{"status": string(previous)},
		After:      map[string]any{"status": string(newStatus)},
		Metadata: map[string]any{
			"escalated_by": escalatedBy,
			"contract_id":  c.ContractID,
			"total_debt":   c.TotalDebt,
		},
	})

	if s.eventBus != nil {
		evt := contracts.CollectionEscalatedEvent{
			EventIDVal: events.DeriveNotificationID(id, "collection.escalated", string(newStatus)),
			Data: contracts.CollectionEscalatedEventPayload{
				CollectionID:   c.ID,
				ContractID:     c.ContractID,
				TenantID:       c.TenantID,
				DebtorID:       c.DebtorID,
				PreviousStatus: string(previous),
				NewStatus:      string(newStatus),
				TotalDebt:      c.TotalDebt,
				EscalatedBy:    escalatedBy,
				Timestamp:      time.Now().UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("collection.escalated: failed to publish for collection=%s: %v", c.ID, err)
		}
	}
	return c, nil
}

func (s *CollectionService) AddAction(ctx context.Context, tenantID, id string, action collection.Action) error {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if c == nil {
		return fmt.Errorf("collection not found")
	}
	return s.repo.AddAction(ctx, tenantID, id, action)
}

func (s *CollectionService) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*collection.Collection, int64, error) {
	return s.repo.List(ctx, tenantID, status, limit, offset)
}

// SetJudicialProcess registra (ou atualiza) os metadados do processo
// judicial de uma cobrança (#448): número CNJ, vara, advogado, valor da
// causa, status e próxima audiência. Valida o CNJ e o status; grava o
// processo no metadata da Collection e — se ela ainda não estava
// JUDICIAL — escala via UpdateStatus (que publica o evento). Atualizar
// um processo já existente preserva o CreatedAt original.
func (s *CollectionService) SetJudicialProcess(ctx context.Context, tenantID, id string, jp collection.JudicialProcess, actor string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}

	if !collection.ValidateCNJ(jp.CaseNumber) {
		return nil, fmt.Errorf("%w: número CNJ %q malformado", ErrInvalidJudicial, jp.CaseNumber)
	}
	if jp.Status == "" {
		jp.Status = collection.JudicialStatusEmTramite
	}
	if !collection.ValidJudicialStatus(jp.Status) {
		return nil, fmt.Errorf("%w: status %q desconhecido", ErrInvalidJudicial, jp.Status)
	}

	now := time.Now()
	// Atualizar um processo já registrado preserva o CreatedAt original.
	if c.Judicial != nil && !c.Judicial.CreatedAt.IsZero() {
		jp.CreatedAt = c.Judicial.CreatedAt
	} else {
		jp.CreatedAt = now
	}
	jp.UpdatedAt = now
	c.Judicial = &jp
	c.Actions = append(c.Actions, collection.Action{
		Date:        now,
		Type:        "judicial_process",
		Description: fmt.Sprintf("Processo judicial %s registrado (%s)", jp.CaseNumber, jp.Status),
		UserID:      actor,
	})
	c.UpdatedAt = now
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "collection.judicial_registered",
		EntityType: "Collection",
		EntityID:   c.ID,
		After: map[string]any{
			"case_number": jp.CaseNumber,
			"court":       jp.Court,
			"status":      string(jp.Status),
			"claim_value": jp.ClaimValue,
		},
		Metadata: map[string]any{"contract_id": c.ContractID, "actor": actor},
	})

	// Escala a cobrança para JUDICIAL via UpdateStatus — que publica o
	// CollectionEscalatedEvent. Idempotente se já estava JUDICIAL.
	if c.Status != collection.StatusJudicial {
		return s.UpdateStatus(ctx, tenantID, id, collection.StatusJudicial, actor)
	}
	return c, nil
}

// ActivateGuarantee aciona a garantia locatícia de uma cobrança (#447):
// registra o GuaranteeActivation, escala a cobrança para
// GUARANTEE_ACTIVATED via UpdateStatus e — quando a garantia é Seguro
// Fiança — chama o adaptador da seguradora para abrir o acionamento.
// Reacionar sobrescreve o registro anterior.
func (s *CollectionService) ActivateGuarantee(ctx context.Context, tenantID, id string, gtype collection.GuaranteeType, amount float64, reason, actor string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}
	if !collection.ValidGuaranteeType(gtype) {
		return nil, fmt.Errorf("%w: tipo de garantia %q desconhecido", ErrInvalidGuarantee, gtype)
	}
	if amount <= 0 {
		return nil, fmt.Errorf("%w: valor acionado deve ser positivo", ErrInvalidGuarantee)
	}

	now := time.Now()
	ga := collection.GuaranteeActivation{
		Type:        gtype,
		Amount:      amount,
		Reason:      reason,
		Status:      collection.GuaranteeStatusRequested,
		RequestedAt: now,
		UpdatedAt:   now,
	}

	// Seguro Fiança envolve uma seguradora — aciona pelo adaptador. Para
	// Fiador/Caução a garantia é interna, sem integração externa.
	if gtype == collection.GuaranteeTypeSeguroFianca {
		ins := s.insurer
		if ins == nil {
			ins = insurer.Default()
		}
		res, ierr := ins.Activate(ctx, insurer.Request{
			CollectionID: c.ID,
			ContractID:   c.ContractID,
			TenantID:     c.TenantID,
			Amount:       amount,
			Reason:       reason,
		})
		if ierr != nil {
			return nil, fmt.Errorf("acionamento na seguradora falhou: %w", ierr)
		}
		ga.InsurerName = res.InsurerName
		ga.InsurerProtocol = res.Protocol
		ga.InsurerResponse = res.Message
		if res.Accepted {
			ga.Status = collection.GuaranteeStatusAccepted
		}
	}

	c.Guarantee = &ga
	c.Actions = append(c.Actions, collection.Action{
		Date:        now,
		Type:        "guarantee_activation",
		Description: fmt.Sprintf("Garantia %s acionada — valor %.2f (%s)", ga.Type, ga.Amount, ga.Status),
		UserID:      actor,
	})
	c.UpdatedAt = now
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "collection.guarantee_activated",
		EntityType: "Collection",
		EntityID:   c.ID,
		After: map[string]any{
			"guarantee_type": string(ga.Type),
			"amount":         ga.Amount,
			"status":         string(ga.Status),
			"insurer_name":   ga.InsurerName,
		},
		Metadata: map[string]any{"contract_id": c.ContractID, "actor": actor},
	})

	if c.Status != collection.StatusGuaranteeActivated {
		return s.UpdateStatus(ctx, tenantID, id, collection.StatusGuaranteeActivated, actor)
	}
	return c, nil
}

// UpdateGuaranteeStatus registra a resposta do garantidor/seguradora
// sobre um acionamento já aberto (#447) — é o ponto de entrada que um
// webhook de seguradora também usaria. Marca ResolvedAt quando o status
// passa a ser terminal.
func (s *CollectionService) UpdateGuaranteeStatus(ctx context.Context, tenantID, id string, newStatus collection.GuaranteeActivationStatus, insurerResponse, actor string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}
	if c.Guarantee == nil {
		return nil, fmt.Errorf("%w: cobrança sem acionamento de garantia", ErrInvalidGuarantee)
	}
	if !collection.ValidGuaranteeActivationStatus(newStatus) {
		return nil, fmt.Errorf("%w: status %q desconhecido", ErrInvalidGuarantee, newStatus)
	}

	previousStatus := c.Guarantee.Status

	now := time.Now()
	c.Guarantee.Status = newStatus
	if insurerResponse != "" {
		c.Guarantee.InsurerResponse = insurerResponse
	}
	c.Guarantee.UpdatedAt = now
	if newStatus.IsTerminal() && c.Guarantee.ResolvedAt == nil {
		c.Guarantee.ResolvedAt = &now
	}
	c.Actions = append(c.Actions, collection.Action{
		Date:        now,
		Type:        "guarantee_activation",
		Description: fmt.Sprintf("Acionamento de garantia atualizado para %s", newStatus),
		UserID:      actor,
	})
	c.UpdatedAt = now
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "collection.guarantee_updated",
		EntityType: "Collection",
		EntityID:   c.ID,
		Before:     map[string]any{"status": string(previousStatus)},
		After:      map[string]any{"status": string(newStatus)},
		Metadata:   map[string]any{"contract_id": c.ContractID, "actor": actor},
	})
	return c, nil
}
