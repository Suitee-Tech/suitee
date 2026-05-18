package service_test

import (
	"context"
	"testing"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/service"
)

// Mock repos
type mockDealRepo struct {
	d *deal.Deal
}

func (m *mockDealRepo) Create(ctx context.Context, d *deal.Deal) error { return nil }
func (m *mockDealRepo) GetByID(ctx context.Context, tenantID, id string) (*deal.Deal, error) {
	return m.d, nil
}
func (m *mockDealRepo) GetByIDInTx(ctx context.Context, _ *sqlx.Tx, tenantID, id string) (*deal.Deal, error) {
	return m.d, nil
}
func (m *mockDealRepo) Update(ctx context.Context, d *deal.Deal) error { return nil }
func (m *mockDealRepo) UpdateInTx(ctx context.Context, _ *sqlx.Tx, d *deal.Deal) error {
	return m.Update(ctx, d)
}
func (m *mockDealRepo) DeleteScoped(ctx context.Context, tenantID, id, accountID string) error {
	return nil
}
func (m *mockDealRepo) Delete(ctx context.Context, tenantID, id string) error { return nil }
func (m *mockDealRepo) List(ctx context.Context, tenantID string, skip, limit int64) ([]*deal.Deal, int64, error) {
	return nil, 0, nil
}
func (m *mockDealRepo) FindByPartyAccountID(ctx context.Context, accountID string) ([]*deal.Deal, error) {
	return nil, nil
}
func (m *mockDealRepo) FindByPartyEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return nil, nil
}
func (m *mockDealRepo) FindByPartyLeadID(ctx context.Context, leadID string) ([]*deal.Deal, error) {
	return nil, nil
}
func (m *mockDealRepo) FindBySignerEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return nil, nil
}
func (m *mockDealRepo) FindBySignerIdentity(ctx context.Context, document, email string) ([]*deal.Deal, error) {
	return nil, nil
}
func (m *mockDealRepo) GetByIDScoped(ctx context.Context, tenantID, id, accountID string) (*deal.Deal, error) {
	return nil, nil
}
func (m *mockDealRepo) ListByCustomerIDs(ctx context.Context, tenantID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return nil, 0, nil
}
func (m *mockDealRepo) ListByCustomerIDsScoped(ctx context.Context, tenantID, accountID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return nil, 0, nil
}
func (m *mockDealRepo) ListScoped(ctx context.Context, tenantID, accountID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return nil, 0, nil
}
func (m *mockDealRepo) GetStats(ctx context.Context, tenantID string) (int64, float64, error) {
	return 0, 0, nil
}
func (m *mockDealRepo) GetStatsScoped(ctx context.Context, tenantID, accountID string) (int64, float64, error) {
	return 0, 0, nil
}
func (m *mockDealRepo) Search(ctx context.Context, tenantID string, filter deal.DealFilter) ([]*deal.Deal, int64, error) {
	return nil, 0, nil
}

type mockContractRepo struct {
	c *contract.Contract
}

func (m *mockContractRepo) Create(ctx context.Context, c *contract.Contract) error {
	m.c = c
	return nil
}
func (m *mockContractRepo) GetByID(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	return m.c, nil
}
func (m *mockContractRepo) GetByDealID(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	return nil, nil
}
func (m *mockContractRepo) Update(ctx context.Context, c *contract.Contract) error {
	m.c = c
	return nil
}
func (m *mockContractRepo) UpdateInTx(ctx context.Context, _ *sqlx.Tx, c *contract.Contract) error {
	return m.Update(ctx, c)
}
func (m *mockContractRepo) Delete(ctx context.Context, id, tenantID string) error { return nil }
func (m *mockContractRepo) List(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	return nil, nil
}
func (m *mockContractRepo) ListByPropertyID(ctx context.Context, propertyID string) ([]*contract.Contract, error) {
	if m.c != nil && m.c.PropertyID == propertyID {
		return []*contract.Contract{m.c}, nil
	}
	return nil, nil
}
func (m *mockContractRepo) ListAutoAdjustDue(ctx context.Context, today time.Time) ([]*contract.Contract, error) {
	return nil, nil
}

type mockEventBus struct{}

func (m *mockEventBus) Publish(ctx context.Context, event events.Event) error         { return nil }
func (m *mockEventBus) PublishReliable(ctx context.Context, event events.Event) error { return nil }
func (m *mockEventBus) Subscribe(topic string, handler events.EventHandler) error     { return nil }
func (m *mockEventBus) SubscribeWithQueue(queueName, eventName string, handler events.EventHandler) error {
	return nil
}

func TestCreateContract_Validation(t *testing.T) {
	d, _ := deal.New(deal.TypeSale, "prop-1", "owner-1", "cust-1", "broker-1", 1000, "tenant-1")

	dealRepo := &mockDealRepo{d: d}
	contractRepo := &mockContractRepo{}
	svc := service.NewContractService(contractRepo, dealRepo, &mockEventBus{}, nil)

	// Try to create contract with invalid signatory
	req := &contract.CreateContractRequest{
		DealID: d.ID,
		Type:   contract.TypeVenda,
		Signatories: []contract.Signatory{
			{Role: contract.RoleInquilino},
		},
		StartDate: time.Now(),
	}

	_, err := svc.CreateContract(context.Background(), "tenant-1", req)
	if err == nil {
		t.Errorf("Expected error due to invalid signatory role, got nil")
	}

	// Try with valid signatory
	req.Signatories = []contract.Signatory{
		{Role: contract.RoleComprador},
	}
	_, err = svc.CreateContract(context.Background(), "tenant-1", req)
	if err != nil {
		t.Errorf("Expected no error, got %v", err)
	}
}
