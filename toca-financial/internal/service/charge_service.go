package service

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

type ChargeService struct {
	repo             charge.RepositoryInterface
	paymentSvc       *PaymentService
	rentalConfigRepo rental_charge_config.Repository
}

func NewChargeService(repo charge.RepositoryInterface, paymentSvc *PaymentService, rentalConfigRepo rental_charge_config.Repository) *ChargeService {
	return &ChargeService{repo: repo, paymentSvc: paymentSvc, rentalConfigRepo: rentalConfigRepo}
}

func (s *ChargeService) Create(ctx context.Context, contractID, tenantPartyID, ownerID, propertyID, tenantID string, chargeType charge.ChargeType, description, referenceMonth string, amount float64, dueDate time.Time) (*charge.Charge, error) {
	c, err := charge.New(contractID, tenantPartyID, ownerID, propertyID, tenantID, chargeType, description, referenceMonth, amount, dueDate)
	if err != nil {
		return nil, fmt.Errorf("failed to create charge entity: %w", err)
	}

	// Create Payment in AbacatePay automatically
	req := domain.CreatePaymentRequest{
		Amount:      int64(amount * 100),     // convert to cents
		Method:      domain.PaymentMethodPix, // default to PIX
		Description: description,
		Customer: domain.PaymentCustomer{
			Name:  tenantPartyID,        // Mock: usually you'd fetch real tenant details
			Email: "tenant@example.com", // Mock
			TaxID: "00000000000",        // Mock
		},
	}

	if s.paymentSvc != nil {
		pay, err := s.paymentSvc.CreatePayment(ctx, tenantID, req)
		if err == nil && pay != nil {
			c.PaymentID = pay.TransactionID
			c.PaymentURL = pay.PaymentURL
		}
	}

	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *ChargeService) CreateBatch(ctx context.Context, charges []*charge.Charge) error {
	for _, c := range charges {
		if c == nil {
			continue
		}

		if s.paymentSvc != nil && c.PaymentID == "" {
			req := domain.CreatePaymentRequest{
				Amount:      c.TotalAmount.Cents(),
				Method:      domain.PaymentMethodPix,
				Description: c.Description,
				Customer: domain.PaymentCustomer{
					Name:  c.TenantPartyID,
					Email: "tenant@example.com",
					TaxID: "00000000000",
				},
			}

			pay, err := s.paymentSvc.CreatePayment(ctx, c.TenantID, req)
			if err == nil && pay != nil {
				c.PaymentID = pay.TransactionID
				c.PaymentURL = pay.PaymentURL
			}
		}

		if err := s.repo.Create(ctx, c); err != nil {
			return err
		}
	}
	return nil
}

func (s *ChargeService) GetByID(ctx context.Context, tenantID, id string) (*charge.Charge, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("charge not found")
	}
	return c, nil
}

func (s *ChargeService) Update(ctx context.Context, c *charge.Charge) error {
	return s.repo.Update(ctx, c)
}

func (s *ChargeService) MarkPaid(ctx context.Context, tenantID, id, paymentMethod string, paidAmount float64) (*charge.Charge, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("charge not found")
	}
	if c.Status == charge.StatusPaid {
		return nil, fmt.Errorf("charge already paid")
	}
	if c.Status == charge.StatusCancelled {
		return nil, fmt.Errorf("cannot pay cancelled charge")
	}

	now := time.Now()
	c.PaidAt = &now
	moneyAmount := valueobjects.NewMoneyFromFloat(paidAmount)
	c.PaidAmount = &moneyAmount
	c.PaymentMethod = paymentMethod

	if paidAmount >= c.TotalAmount.Float() {
		c.Status = charge.StatusPaid
	} else {
		c.Status = charge.StatusPartiallyPaid
	}

	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}

	if s.rentalConfigRepo != nil && c.Status == charge.StatusPaid {
		cfg, err := s.rentalConfigRepo.GetByContractID(ctx, tenantID, c.ContractID)
		if err == nil && cfg != nil && !cfg.FirstChargePaid {
			ay, am, ad := c.DueDate.Date()
			by, bm, bd := cfg.FirstChargeDate.Date()
			if ay == by && am == bm && ad == bd {
				cfg.FirstChargePaid = true
				_ = s.rentalConfigRepo.Update(ctx, cfg)
			}
		}
	}

	return c, nil
}

func (s *ChargeService) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, status, referenceMonth, limit, offset)
}

func (s *ChargeService) ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return s.repo.ListByPartyIDs(ctx, tenantID, partyIDs, status, referenceMonth, limit, offset)
}

func (s *ChargeService) Search(ctx context.Context, tenantID string, filter charge.SearchFilter) ([]*charge.Charge, int64, error) {
	return s.repo.Search(ctx, tenantID, filter)
}

func (s *ChargeService) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return s.repo.ListOverdue(ctx, tenantID)
}

func (s *ChargeService) ListInternalCharges(ctx context.Context, dealID, accountID, role string) ([]*charge.Charge, error) {
	return s.repo.ListByDealAndCustomer(ctx, dealID, accountID, role)
}
