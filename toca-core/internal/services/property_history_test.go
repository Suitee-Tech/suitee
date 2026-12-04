package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca-core/internal/domain/core/address"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	appctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakePropertyHistoryRepo struct {
	prices []*property.PriceHistoryEntry
	owners []*property.OwnerHistoryEntry
}

func (f *fakePropertyHistoryRepo) RecordPriceChange(_ context.Context, entry *property.PriceHistoryEntry) error {
	cp := *entry
	if cp.ID == "" {
		cp.ID = "price-" + time.Now().Format("150405.000000")
	}
	f.prices = append(f.prices, &cp)
	return nil
}

func (f *fakePropertyHistoryRepo) ListPriceHistory(_ context.Context, tenantID, propertyID string) ([]*property.PriceHistoryEntry, error) {
	out := make([]*property.PriceHistoryEntry, 0)
	for i := len(f.prices) - 1; i >= 0; i-- {
		p := f.prices[i]
		if p.TenantID == tenantID && p.PropertyID == propertyID {
			cp := *p
			out = append(out, &cp)
		}
	}
	return out, nil
}

func (f *fakePropertyHistoryRepo) SyncOwners(
	_ context.Context,
	tenantID, propertyID string,
	currentOwners []property.OwnerRef,
	openReason, closeReason, dealID, contractID string,
	at time.Time,
) error {
	desired := make(map[string]property.OwnerRef, len(currentOwners))
	for _, ow := range currentOwners {
		desired[ow.ID] = ow
	}
	active := make(map[string]*property.OwnerHistoryEntry)
	for _, entry := range f.owners {
		if entry.TenantID != tenantID || entry.PropertyID != propertyID || !entry.IsCurrent {
			continue
		}
		if _, keep := desired[entry.LeadID]; !keep {
			end := at
			entry.IsCurrent = false
			entry.EndedAt = &end
			entry.Reason = closeReason
			if entry.DealID == "" {
				entry.DealID = dealID
			}
			if entry.ContractID == "" {
				entry.ContractID = contractID
			}
			continue
		}
		active[entry.LeadID] = entry
	}
	for _, ow := range currentOwners {
		if cur, ok := active[ow.ID]; ok {
			pct := ow.Percentage
			cur.Percentage = &pct
			continue
		}
		pct := ow.Percentage
		started := ow.Since
		if started.IsZero() {
			started = at
		}
		f.owners = append(f.owners, &property.OwnerHistoryEntry{
			ID:         "owner-" + ow.ID + "-" + openReason,
			TenantID:   tenantID,
			PropertyID: propertyID,
			LeadID:     ow.ID,
			OwnerType:  ow.Type,
			Percentage: &pct,
			StartedAt:  started,
			IsCurrent:  true,
			Reason:     openReason,
			DealID:     dealID,
			ContractID: contractID,
			CreatedAt:  at,
		})
	}
	return nil
}

func (f *fakePropertyHistoryRepo) ListOwnerHistory(_ context.Context, tenantID, propertyID string) ([]*property.OwnerHistoryEntry, error) {
	out := make([]*property.OwnerHistoryEntry, 0)
	for _, o := range f.owners {
		if o.TenantID == tenantID && o.PropertyID == propertyID {
			cp := *o
			out = append(out, &cp)
		}
	}
	return out, nil
}

func newTestProperty(id, tenantID string, saleAmt, rentAmt float64, ownerIDs ...string) *property.Property {
	owners := make([]property.OwnerRef, 0, len(ownerIDs))
	for _, oid := range ownerIDs {
		owners = append(owners, property.OwnerRef{ID: oid, Type: "person", Percentage: 100 / float64(len(ownerIDs))})
	}
	p := &property.Property{
		ID:                id,
		TenantID:          tenantID,
		Title:             "Cobertura Jardins",
		Status:            property.PropertyStatusPublished,
		PublicationStatus: property.PublicationStatusPublished,
		PropertyType:      property.PropertyTypeApartment,
		ListingType:       property.ListingTypeSale,
		Condition:         property.PropertyConditionUsed,
		Address: address.Address{
			Street:       "Rua Augusta",
			Number:       "1000",
			Neighborhood: "Cerqueira César",
			City:         "São Paulo",
			State:        "SP",
			StateCode:    "SP",
			PostalCode:   "01412000",
			Country:      "Brasil",
			CountryCode:  "BR",
		},
		Owners: owners,
	}
	if saleAmt > 0 {
		p.Pricing.SalePrice = &property.Money{CurrentAmount: saleAmt, Currency: "BRL"}
	}
	if rentAmt > 0 {
		p.Pricing.RentPrice = &property.Money{CurrentAmount: rentAmt, Currency: "BRL"}
	}
	return p
}

func TestPropertyService_PriceAndOwnerHistoryLifecycle(t *testing.T) {
	repo := newFakePropertyRepo()
	histRepo := &fakePropertyHistoryRepo{}
	svc := NewPropertyService(repo)
	svc.SetHistoryRepo(histRepo)

	ctx := appctx.WithTenantID(context.Background(), "tenant-1")

	p := newTestProperty("prop-1", "tenant-1", 500000, 3000, "owner-1")
	require.NoError(t, svc.Create(ctx, p))
	assert.Equal(t, float64(500000), p.Pricing.SalePrice.OriginalAmount)
	assert.Equal(t, float64(3000), p.Pricing.RentPrice.OriginalAmount)

	// Increase sale (+10%) and reduce rent (-10%) + replace owner
	updated := newTestProperty("prop-1", "tenant-1", 550000, 2700, "owner-2")
	require.NoError(t, svc.Update(ctx, updated))

	// OriginalAmount stays preserved across updates
	assert.Equal(t, float64(500000), updated.Pricing.SalePrice.OriginalAmount)
	assert.Equal(t, float64(3000), updated.Pricing.RentPrice.OriginalAmount)

	hist, err := svc.GetHistory(ctx, "prop-1")
	require.NoError(t, err)
	require.Len(t, hist.PriceHistory, 4)

	var saleDelta, rentDelta *property.PriceHistoryEntry
	for _, entry := range hist.PriceHistory {
		if entry.Source == "update" && entry.PriceKind == property.PriceKindSale {
			saleDelta = entry
		}
		if entry.Source == "update" && entry.PriceKind == property.PriceKindRent {
			rentDelta = entry
		}
	}
	require.NotNil(t, saleDelta)
	assert.Equal(t, float64(50000), saleDelta.DeltaAmount)
	require.NotNil(t, saleDelta.DeltaPct)
	assert.Equal(t, float64(10), *saleDelta.DeltaPct)

	require.NotNil(t, rentDelta)
	assert.Equal(t, float64(-300), rentDelta.DeltaAmount)
	require.NotNil(t, rentDelta.DeltaPct)
	assert.Equal(t, float64(-10), *rentDelta.DeltaPct)

	require.Len(t, hist.OwnerHistory, 2)
	assert.False(t, hist.OwnerHistory[0].IsCurrent)
	assert.Equal(t, "removed", hist.OwnerHistory[0].Reason)
	assert.NotNil(t, hist.OwnerHistory[0].EndedAt)
	assert.True(t, hist.OwnerHistory[1].IsCurrent)
	assert.Equal(t, "owner-2", hist.OwnerHistory[1].LeadID)
}

func TestContractSignedPropertyHandler_TransfersSaleOwnershipOnly(t *testing.T) {
	repo := newFakePropertyRepo()
	histRepo := &fakePropertyHistoryRepo{}
	svc := NewPropertyService(repo)
	svc.SetHistoryRepo(histRepo)

	ctx := appctx.WithTenantID(context.Background(), "tenant-1")
	require.NoError(t, svc.Create(ctx, newTestProperty("prop-sale", "tenant-1", 800000, 0, "seller-lead")))
	require.NoError(t, svc.Create(ctx, newTestProperty("prop-rent", "tenant-1", 0, 4000, "landlord-lead")))

	handler := NewContractSignedPropertyHandler(svc, nil)

	// Rental signing keeps owner unchanged
	require.NoError(t, handler(context.Background(), contracts.ContractSignedEvent{
		Data: contracts.ContractSignedEventPayload{
			TenantID:   "tenant-1",
			PropertyID: "prop-rent",
			DealID:     "deal-rent",
			ContractID: "contract-rent",
			Type:       "locacao",
			CustomerID: "tenant-lead",
			SignedAt:   time.Now().UTC().Format(time.RFC3339),
		},
	}))
	rentProp, err := svc.GetByIDForTenant(context.Background(), "tenant-1", "prop-rent")
	require.NoError(t, err)
	require.Len(t, rentProp.Owners, 1)
	assert.Equal(t, "landlord-lead", rentProp.Owners[0].ID)

	// Sale signing transitions ownership to buyer(s)
	require.NoError(t, handler(context.Background(), contracts.ContractSignedEvent{
		Data: contracts.ContractSignedEventPayload{
			TenantID:   "tenant-1",
			PropertyID: "prop-sale",
			DealID:     "deal-sale",
			ContractID: "contract-sale",
			Type:       "venda",
			CustomerID: "buyer-lead",
			SignedAt:   time.Now().UTC().Format(time.RFC3339),
			Parties: []contracts.PartyPayload{
				{LeadID: "buyer-lead", Role: "buyer", SharePct: 100},
			},
		},
	}))
	saleProp, err := svc.GetByIDForTenant(context.Background(), "tenant-1", "prop-sale")
	require.NoError(t, err)
	require.Len(t, saleProp.Owners, 1)
	assert.Equal(t, "buyer-lead", saleProp.Owners[0].ID)

	hist, err := svc.GetHistory(ctx, "prop-sale")
	require.NoError(t, err)
	require.Len(t, hist.OwnerHistory, 2)
	assert.False(t, hist.OwnerHistory[0].IsCurrent)
	assert.Equal(t, "sold", hist.OwnerHistory[0].Reason)
	assert.True(t, hist.OwnerHistory[1].IsCurrent)
	assert.Equal(t, "purchase", hist.OwnerHistory[1].Reason)
	assert.Equal(t, "deal-sale", hist.OwnerHistory[1].DealID)
	assert.Equal(t, "contract-sale", hist.OwnerHistory[1].ContractID)
}

type fakeCrossRepoWithCtx struct {
	observedTenantIDs []string
	leads             map[string]bool
	brokers           map[string]bool
	leadErr           error
}

func (f *fakeCrossRepoWithCtx) BrokerExists(_ context.Context, _, id string) (bool, error) {
	return f.brokers[id], nil
}

func (f *fakeCrossRepoWithCtx) LeadExists(ctx context.Context, _, id string) (bool, error) {
	tid, _ := appctx.GetTenantID(ctx)
	f.observedTenantIDs = append(f.observedTenantIDs, tid)
	if f.leadErr != nil {
		return false, f.leadErr
	}
	return f.leads[id], nil
}

func TestContractSignedPropertyHandler_SetsTenantContextAndPropagatesErrors(t *testing.T) {
	repo := newFakePropertyRepo()
	histRepo := &fakePropertyHistoryRepo{}
	cross := &fakeCrossRepoWithCtx{
		leads: map[string]bool{"seller-1": true, "buyer-1": true},
	}
	svc := NewPropertyServiceWithCrossRepo(repo, cross)
	svc.SetHistoryRepo(histRepo)

	ctx := appctx.WithTenantID(context.Background(), "tenant-1")
	require.NoError(t, svc.Create(ctx, newTestProperty("prop-1", "tenant-1", 750000, 0, "seller-1")))

	handler := NewContractSignedPropertyHandler(svc, cross)
	require.NoError(t, handler(context.Background(), contracts.ContractSignedEvent{
		Data: contracts.ContractSignedEventPayload{
			TenantID:   "tenant-1",
			PropertyID: "prop-1",
			DealID:     "deal-1",
			ContractID: "contract-1",
			Type:       "sale",
			CustomerID: "buyer-1",
		},
	}))
	assert.Contains(t, cross.observedTenantIDs, "tenant-1")

	cross.leadErr = errors.New("rls unavailable")
	err := handler(context.Background(), contracts.ContractSignedEvent{
		Data: contracts.ContractSignedEventPayload{
			TenantID:   "tenant-1",
			PropertyID: "prop-1",
			DealID:     "deal-2",
			ContractID: "contract-2",
			Type:       "venda",
			CustomerID: "buyer-1",
		},
	})
	require.Error(t, err)
}

func TestPropertyService_UpdatePreservesServerManagedRefsAndValidatesTenant(t *testing.T) {
	repo := newFakePropertyRepo()
	cross := &fakeCrossRepoWithCtx{
		leads:   map[string]bool{"owner-1": true},
		brokers: map[string]bool{"broker-1": true},
	}
	svc := NewPropertyServiceWithCrossRepo(repo, cross)

	ctx := appctx.WithTenantID(context.Background(), "tenant-1")
	p := newTestProperty("prop-preserve", "tenant-1", 600000, 0, "owner-1")
	p.DisplayID = "IMV-042"
	p.ActiveDealID = "deal-active"
	p.IntermediationContractID = "ct-interm"
	p.InterestedLeads = []property.InterestedLeadRef{{LeadID: "lead-int"}}
	require.NoError(t, svc.Create(ctx, p))

	updateReq := newTestProperty("prop-preserve", "tenant-1", 650000, 0, "owner-1")
	require.NoError(t, svc.Update(ctx, updateReq))
	assert.Equal(t, "IMV-042", updateReq.DisplayID)
	assert.Equal(t, "deal-active", updateReq.ActiveDealID)
	assert.Equal(t, "ct-interm", updateReq.IntermediationContractID)
	require.Len(t, updateReq.InterestedLeads, 1)
	assert.Equal(t, "lead-int", updateReq.InterestedLeads[0].LeadID)

	foreignUpdate := newTestProperty("prop-preserve", "tenant-1", 650000, 0, "foreign-owner")
	err := svc.Update(ctx, foreignUpdate)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "invalid owner")
}
