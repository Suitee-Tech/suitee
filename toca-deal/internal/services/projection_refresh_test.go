package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type projContractRepo struct {
	contract.Repository
	list    []*contract.Contract
	updated []*contract.Contract
}

func (r *projContractRepo) ListByPropertyID(_ context.Context, _ string) ([]*contract.Contract, error) {
	return r.list, nil
}

func (r *projContractRepo) GetByDealID(_ context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	var out []*contract.Contract
	for _, c := range r.list {
		if c != nil && c.TenantID == tenantID && c.DealID == dealID {
			out = append(out, c)
		}
	}
	return out, nil
}

func (r *projContractRepo) Update(_ context.Context, c *contract.Contract) error {
	r.updated = append(r.updated, c)
	return nil
}

type projDealRepo struct {
	deal.Repository
	deals   []*deal.Deal
	updated []*deal.Deal
}

func (r *projDealRepo) GetByID(_ context.Context, tenantID, id string) (*deal.Deal, error) {
	for _, d := range r.deals {
		if d != nil && d.TenantID == tenantID && d.ID == id {
			return d, nil
		}
	}
	return nil, assert.AnError
}

func (r *projDealRepo) FindByPropertyID(_ context.Context, propertyID string) ([]*deal.Deal, error) {
	var out []*deal.Deal
	for _, d := range r.deals {
		if d != nil && d.PropertyID == propertyID {
			out = append(out, d)
		}
	}
	return out, nil
}

func (r *projDealRepo) Update(_ context.Context, d *deal.Deal) error {
	r.updated = append(r.updated, d)
	return nil
}

func (r *projDealRepo) UpdateIfUnchanged(ctx context.Context, d *deal.Deal, _ time.Time) error {
	return r.Update(ctx, d)
}

type fakePropEvent struct {
	payload interface{}
}

func (e fakePropEvent) EventID() string      { return "evt-1" }
func (e fakePropEvent) Name() string         { return "property.updated" }
func (e fakePropEvent) Payload() interface{} { return e.payload }

func TestPropertyUpdatedProjectionHandler_SyncsOpenDealsAndContractTitles(t *testing.T) {
	cRepo := &projContractRepo{
		list: []*contract.Contract{
			{ID: "c-signed", TenantID: "t1", DealID: "deal-with-contract", PropertyID: "prop-1", PropertyTitle: "Antigo", Value: 5000, Status: contract.StatusSigned},
		},
	}
	dRepo := &projDealRepo{
		deals: []*deal.Deal{
			{ID: "deal-rent-open", TenantID: "t1", PropertyID: "prop-1", Type: deal.TypeRent, Status: deal.StatusNegotiation, Value: 5000},
			{ID: "deal-sale-open", TenantID: "t1", PropertyID: "prop-1", Type: deal.TypeSale, Status: deal.StatusNegotiation, Value: 900000},
			{ID: "deal-with-proposal", TenantID: "t1", PropertyID: "prop-1", Type: deal.TypeRent, Status: deal.StatusNegotiation, Value: 4800, Proposals: []deal.Proposal{{ID: "p-1"}}},
			{ID: "deal-with-contract", TenantID: "t1", PropertyID: "prop-1", Type: deal.TypeRent, Status: deal.StatusContract, Value: 5000},
			{ID: "deal-converted", TenantID: "t1", PropertyID: "prop-1", Type: deal.TypeRent, Status: deal.StatusConverted, Value: 5000},
		},
	}

	handler := NewPropertyUpdatedProjectionHandler(cRepo, dRepo)
	err := handler(context.Background(), fakePropEvent{
		payload: map[string]interface{}{
			"property_id":    "prop-1",
			"tenant_id":      "t1",
			"property_title": "Casa Santa Cruz",
			"listing_type":   "rent",
			"expected_value": 9000.0,
			"sale_price":     1200000.0,
			"rent_price":     9000.0,
		},
	})
	require.NoError(t, err)

	require.Len(t, cRepo.updated, 1)
	assert.Equal(t, "Casa Santa Cruz", cRepo.updated[0].PropertyTitle)
	assert.Equal(t, 5000.0, cRepo.updated[0].Value)

	require.Len(t, dRepo.updated, 2)
	assert.Equal(t, "deal-rent-open", dRepo.updated[0].ID)
	assert.Equal(t, 9000.0, dRepo.updated[0].Value)
	assert.Equal(t, "deal-sale-open", dRepo.updated[1].ID)
	assert.Equal(t, 1200000.0, dRepo.updated[1].Value)

	// Verify typed payload support too.
	err = handler(context.Background(), fakePropEvent{
		payload: contracts.PropertyUpdatedEventPayload{
			PropertyID:    "prop-1",
			TenantID:      "t1",
			PropertyTitle: "Casa Santa Cruz",
			ListingType:   "rent",
			ExpectedValue: 9500,
			RentPrice:     9500,
			SalePrice:     1200000,
		},
	})
	require.NoError(t, err)
	assert.Equal(t, 9500.0, dRepo.deals[0].Value)
}

func TestUpdateDetailsAuthorized_ValueTypeAndLocking(t *testing.T) {
	cRepo := &projContractRepo{
		list: []*contract.Contract{
			{ID: "c-draft", TenantID: "t1", DealID: "deal-draft", PropertyID: "prop-1", Value: 5000, Status: contract.StatusDraft},
			{ID: "c-signed", TenantID: "t1", DealID: "deal-signed", PropertyID: "prop-1", Value: 5000, Status: contract.StatusSigned},
		},
	}
	dRepo := &projDealRepo{
		deals: []*deal.Deal{
			{ID: "deal-draft", TenantID: "t1", PropertyID: "prop-1", Type: deal.TypeRent, Status: deal.StatusNegotiation, Value: 5000},
			{ID: "deal-signed", TenantID: "t1", PropertyID: "prop-1", Type: deal.TypeRent, Status: deal.StatusContract, Value: 5000},
		},
	}

	svc := NewDealService(dRepo, nil, nil, nil, nil).WithContractRepo(cRepo)

	newVal := 9000.0
	newType := deal.TypeRent
	updated, err := svc.UpdateDetailsAuthorized(context.Background(), "t1", "deal-draft", "", &newVal, &newType, "user-1", true)
	require.NoError(t, err)
	assert.Equal(t, 9000.0, updated.Value)
	assert.Equal(t, 9000.0, cRepo.list[0].Value)

	_, err = svc.UpdateDetailsAuthorized(context.Background(), "t1", "deal-signed", "", &newVal, nil, "user-1", true)
	require.Error(t, err)
	assert.ErrorIs(t, err, ErrDealLocked)
}
