package service

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

type ContractService struct {
	contractRepo contract.Repository
	dealRepo     deal.Repository
	eventBus     events.EventBus
}

func NewContractService(contractRepo contract.Repository, dealRepo deal.Repository, eventBus events.EventBus) *ContractService {
	return &ContractService{
		contractRepo: contractRepo,
		dealRepo:     dealRepo,
		eventBus:     eventBus,
	}
}

func (s *ContractService) CreateContract(ctx context.Context, tenantID string, req *contract.CreateContractRequest) (*contract.Contract, error) {
	// 1. Verify Deal exists
	d, err := s.dealRepo.GetByID(ctx, req.DealID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, errors.New("deal not found")
	}
	if d.TenantID != tenantID {
		return nil, errors.New("unauthorized")
	}

	// 1.5 Validate signatories
	if err := contract.ValidateSignatories(req.Type, req.Signatories); err != nil {
		return nil, err
	}

	// 2. Create Contract
	c := contract.New(
		req.DealID,
		req.Content,
		req.Signatories,
		req.StartDate,
		req.EndDate,
		tenantID,
	)

	if err := s.contractRepo.Create(ctx, c); err != nil {
		return nil, err
	}

	return c, nil
}

func (s *ContractService) GetContract(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	if c.TenantID != tenantID {
		return nil, errors.New("unauthorized")
	}
	return c, nil
}

func (s *ContractService) SignContract(ctx context.Context, tenantID, contractID, signatoryID, signature string) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, contractID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	if c.TenantID != tenantID {
		return nil, errors.New("unauthorized")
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

	if err := s.contractRepo.Update(ctx, c); err != nil {
		return nil, err
	}

	// Publish Event if signed
	if allSigned {
		// Fetch deal to enrich event
		d, _ := s.dealRepo.GetByID(ctx, c.DealID)
		
		var event contract.ContractSignedEvent
		event.ContractID = c.ID
		event.DealID = c.DealID
		event.TenantID = c.TenantID
		event.SignedAt = now.Format(time.RFC3339)
		
		if d != nil {
			event.Type = string(d.Type)
			event.Value = d.Value
			event.CommissionPct = d.Commission
			event.CustomerID = d.CustomerID
			event.OwnerID = d.OwnerID
			event.PropertyID = d.PropertyID
			
			var bps []contract.BrokerParticipationPayload
			for _, bp := range d.BrokerParticipations {
				bps = append(bps, contract.BrokerParticipationPayload{
					BrokerID:   bp.BrokerID,
					Role:       string(bp.Role),
					Percentage: bp.Percentage,
				})
			}
			event.BrokerParticipations = bps
		}

		// Fire and forget or handle error? For now log error if fails but return success
		if err := s.eventBus.Publish(ctx, event); err != nil {
			// Log error
		}
	}

	return c, nil
}

func (s *ContractService) ListContractsByDeal(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	// Verify deal ownership (optional but recommended)
	d, err := s.dealRepo.GetByID(ctx, dealID)
	if err != nil {
		return nil, err
	}
	if d == nil || d.TenantID != tenantID {
		return nil, errors.New("deal not found or unauthorized")
	}

	return s.contractRepo.GetByDealID(ctx, dealID)
}

func (s *ContractService) ListContracts(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	return s.contractRepo.List(ctx, tenantID, status)
}

func (s *ContractService) UpdateContract(ctx context.Context, tenantID, id string, req *contract.CreateContractRequest) (*contract.Contract, error) {
	c, err := s.contractRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("contract not found")
	}
	if c.TenantID != tenantID {
		return nil, errors.New("unauthorized")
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
	c, err := s.contractRepo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if c == nil {
		return errors.New("contract not found")
	}
	if c.TenantID != tenantID {
		return errors.New("unauthorized")
	}
	return s.contractRepo.Delete(ctx, id, tenantID)
}
