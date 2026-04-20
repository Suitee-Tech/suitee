package service

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type ContractService struct {
	contractRepo contract.Repository
	dealRepo     deal.Repository
	eventBus     events.EventBus
	db           *mongo.Database
}

func NewContractService(contractRepo contract.Repository, dealRepo deal.Repository, eventBus events.EventBus, db *mongo.Database) *ContractService {
	return &ContractService{
		contractRepo: contractRepo,
		dealRepo:     dealRepo,
		eventBus:     eventBus,
		db:           db,
	}
}

func (s *ContractService) CreateContract(ctx context.Context, tenantID string, req *contract.CreateContractRequest) (*contract.Contract, error) {
	// 1. Verify Deal exists
	d, err := s.dealRepo.GetByID(ctx, tenantID, req.DealID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, errors.New("deal not found")
	}

	// 1.5 Validate signatories
	if err := contract.ValidateSignatories(req.Type, req.Signatories); err != nil {
		return nil, err
	}

	// 2. Create Contract
	c, err := contract.New(
		req.DealID,
		req.Content,
		req.Signatories,
		req.StartDate,
		req.EndDate,
		tenantID,
		req.Type,
	)
	if err != nil {
		return nil, err
	}

	if err := s.contractRepo.Create(ctx, c); err != nil {
		return nil, err
	}

	return c, nil
}

func (s *ContractService) GetContract(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	return c, nil
}

func (s *ContractService) SignContract(ctx context.Context, tenantID, contractID, signatoryID, signature string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}

	// Find Signatory
	found := false
	allSigned := true
	now := time.Now()

	for i, sig := range c.Signatories {
		if sig.ID == signatoryID {
			c.Signatories[i].Signature = signature
			c.Signatories[i].SignedAt = &now
			found = true
		}
		if c.Signatories[i].SignedAt == nil {
			allSigned = false
		}
	}

	if !found {
		return nil, errors.New("signatory not found in contract")
	}

	// Update Status if all signed
	if allSigned {
		c.Status = contract.StatusSigned
	} else {
		c.Status = contract.StatusPending
	}

	rb, useOutbox := s.eventBus.(*events.RabbitMQEventBus)
	if allSigned && useOutbox && s.db != nil {
		session, err := s.db.Client().StartSession()
		if err != nil {
			return nil, err
		}
		defer session.EndSession(ctx)

		err = mongo.WithSession(ctx, session, func(sc context.Context) error {
			if err := session.StartTransaction(); err != nil {
				return err
			}

			if err := s.contractRepo.Update(sc, c); err != nil {
				_ = session.AbortTransaction(sc)
				return err
			}

			d, _ := s.dealRepo.GetByID(sc, tenantID, c.DealID)

			var event contract.ContractSignedEvent
			event.Data.ContractID = c.ID
			event.Data.DealID = c.DealID
			event.Data.TenantID = c.TenantID
			event.Data.SignedAt = now.Format(time.RFC3339)
			event.Data.StartDate = c.StartDate.Format(time.RFC3339)
			if c.EndDate != nil {
				event.Data.EndDate = c.EndDate.Format(time.RFC3339)
			}

			if d != nil {
				event.Data.Type = string(d.Type)
				event.Data.Value = d.Value
				event.Data.CommissionPct = d.Commission
				event.Data.CustomerID = d.CustomerID
				event.Data.OwnerID = d.OwnerID
				event.Data.PropertyID = d.PropertyID

				var bps []contract.BrokerParticipationPayload
				for _, bp := range d.BrokerParticipations {
					bps = append(bps, contract.BrokerParticipationPayload{
						BrokerID:   bp.BrokerID,
						Role:       string(bp.Role),
						Percentage: bp.Percentage,
					})
				}
				event.Data.BrokerParticipations = bps

				var parties []contract.PartyPayload
				for _, p := range d.Parties {
					parties = append(parties, contract.PartyPayload{
						PartyID:   p.ID,
						LeadID:    p.LeadID,
						AccountID: p.AccountID,
						Email:     p.Email,
						Role:      string(p.Role),
						IsPrimary: p.IsPrimary,
						SharePct:  p.SharePct,
					})
				}
				event.Data.Parties = parties
			}

			if _, err := rb.EnqueueOutbox(sc, event); err != nil {
				_ = session.AbortTransaction(sc)
				return err
			}

			return session.CommitTransaction(sc)
		})
		if err != nil {
			return nil, err
		}
	} else {
		if err := s.contractRepo.Update(ctx, c); err != nil {
			return nil, err
		}

		if allSigned {
			d, _ := s.dealRepo.GetByID(ctx, tenantID, c.DealID)

			var event contract.ContractSignedEvent
			event.Data.ContractID = c.ID
			event.Data.DealID = c.DealID
			event.Data.TenantID = c.TenantID
			event.Data.SignedAt = now.Format(time.RFC3339)
			event.Data.StartDate = c.StartDate.Format(time.RFC3339)
			if c.EndDate != nil {
				event.Data.EndDate = c.EndDate.Format(time.RFC3339)
			}

			if d != nil {
				event.Data.Type = string(d.Type)
				event.Data.Value = d.Value
				event.Data.CommissionPct = d.Commission
				event.Data.CustomerID = d.CustomerID
				event.Data.OwnerID = d.OwnerID
				event.Data.PropertyID = d.PropertyID

				var bps []contract.BrokerParticipationPayload
				for _, bp := range d.BrokerParticipations {
					bps = append(bps, contract.BrokerParticipationPayload{
						BrokerID:   bp.BrokerID,
						Role:       string(bp.Role),
						Percentage: bp.Percentage,
					})
				}
				event.Data.BrokerParticipations = bps

				var parties []contract.PartyPayload
				for _, p := range d.Parties {
					parties = append(parties, contract.PartyPayload{
						PartyID:   p.ID,
						LeadID:    p.LeadID,
						AccountID: p.AccountID,
						Email:     p.Email,
						Role:      string(p.Role),
						IsPrimary: p.IsPrimary,
						SharePct:  p.SharePct,
					})
				}
				event.Data.Parties = parties
			}

			_ = s.eventBus.Publish(ctx, event)
		}
	}

	return c, nil
}

func (s *ContractService) ListContractsByDeal(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	return s.contractRepo.GetByDealID(ctx, tenantID, dealID)
}

func (s *ContractService) ListContracts(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	return s.contractRepo.List(ctx, tenantID, status)
}

func (s *ContractService) UpdateContract(ctx context.Context, tenantID, id string, req *contract.CreateContractRequest) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}

	if req.Status != "" {
		c.Status = req.Status
	}
	if req.Type != "" {
		c.Type = req.Type
	}
	if req.PropertyID != "" {
		c.PropertyID = req.PropertyID
	}
	if req.PropertyTitle != "" {
		c.PropertyTitle = req.PropertyTitle
	}
	if req.Client != "" {
		c.Client = req.Client
	}
	if req.Value > 0 {
		c.Value = req.Value
	}
	if req.CommissionPct > 0 {
		c.CommissionPct = req.CommissionPct
	}
	if req.AdjustIndex != "" {
		c.AdjustIndex = req.AdjustIndex
	}
	c.AutoAdjust = req.AutoAdjust
	if req.NextAdjustment != "" {
		c.NextAdjustment = req.NextAdjustment
	}
	if req.Content != "" {
		c.Content = req.Content
	}
	if req.Signatories != nil {
		contractType := c.Type
		if req.Type != "" {
			contractType = req.Type
		}
		if err := contract.ValidateSignatories(contractType, req.Signatories); err != nil {
			return nil, err
		}
		c.Signatories = req.Signatories
	}
	if !req.StartDate.IsZero() {
		c.StartDate = req.StartDate
	}
	if req.EndDate != nil {
		c.EndDate = req.EndDate
	}

	if err := s.contractRepo.Update(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *ContractService) DeleteContract(ctx context.Context, tenantID, id string) error {
	return s.contractRepo.Delete(ctx, id, tenantID)
}
