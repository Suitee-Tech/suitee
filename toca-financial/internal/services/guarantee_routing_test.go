package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	"github.com/stretchr/testify/require"
)

type stubRentalRepoForRouting struct {
	rental.Repository
	byContract map[string]*rental.Rental
	byDeal     map[string]*rental.Rental
	updated    []*rental.Rental
}

func (s *stubRentalRepoForRouting) GetByContractID(_ context.Context, tenantID, contractID string) (*rental.Rental, error) {
	r := s.byContract[contractID]
	if r == nil || r.TenantID != tenantID {
		return nil, nil
	}
	return r, nil
}
func (s *stubRentalRepoForRouting) GetByDealID(_ context.Context, tenantID, dealID string) (*rental.Rental, error) {
	r := s.byDeal[dealID]
	if r == nil || r.TenantID != tenantID {
		return nil, nil
	}
	return r, nil
}
func (s *stubRentalRepoForRouting) Update(_ context.Context, r *rental.Rental) error {
	s.updated = append(s.updated, r)
	return nil
}

type stubCollRepoForRouting struct {
	collection.RepositoryInterface
	updated int
}

func (s *stubCollRepoForRouting) Update(_ context.Context, _ *collection.Collection) error {
	s.updated++
	return nil
}

func (s *stubCollRepoForRouting) UpdateIfUpdatedAt(_ context.Context, _ *collection.Collection, _ time.Time) (bool, error) {
	s.updated++
	return true, nil
}

func TestDelinquencyService_RouteByGuarantee(t *testing.T) {
	ctx := context.Background()
	renRepo := &stubRentalRepoForRouting{
		byContract: map[string]*rental.Rental{
			"c-guar": {
				ID: "r-1", TenantID: "t-1", ContractID: "c-guar",
				Guarantee: &rental.GuaranteeSummary{Type: "SEGURO_FIANCA", LegalCategory: "SEGURO_FIANCA", PayoutMode: "GUARANTEED_PAYOUT", ProviderCode: "porto"},
			},
			"c-fia": {
				ID: "r-2", TenantID: "t-1", ContractID: "c-fia",
				Guarantee: &rental.GuaranteeSummary{Type: "FIADOR", LegalCategory: "FIANCA", PayoutMode: "OWN_PORTFOLIO"},
			},
		},
	}
	collRepo := &stubCollRepoForRouting{}
	var triggered []string
	ds := NewDelinquencyService(nil, collRepo, nil, DefaultDelinquencyConfig()).
		WithRentalRepository(renRepo).
		WithGuaranteeActivator(15, func(_ context.Context, _, collID string, gtype collection.GuaranteeType, prov string, amount float64, _, _ string) error {
			triggered = append(triggered, collID+":"+string(gtype)+":"+prov)
			return nil
		})

	// D+10 does NOT trigger yet.
	ds.routeCollectionByGuarantee(ctx, &collection.Collection{
		ID: "col-1", TenantID: "t-1", ContractID: "c-guar", Status: collection.StatusActive, DaysOverdue: 10, TotalDebt: 3000,
	})
	require.Empty(t, triggered)

	// D+15 triggers automatic activation via provider code.
	ds.routeCollectionByGuarantee(ctx, &collection.Collection{
		ID: "col-1", TenantID: "t-1", ContractID: "c-guar", Status: collection.StatusActive, DaysOverdue: 15, TotalDebt: 3000,
	})
	require.Equal(t, []string{"col-1:SEGURO_FIANCA:porto"}, triggered)

	// OWN_PORTFOLIO FIADOR records simultaneous tenant + guarantor notice marker once.
	fiaColl := &collection.Collection{
		ID: "col-2", TenantID: "t-1", ContractID: "c-fia", Status: collection.StatusActive, DaysOverdue: 5, TotalDebt: 3000,
	}
	ds.routeCollectionByGuarantee(ctx, fiaColl)
	ds.routeCollectionByGuarantee(ctx, fiaColl)
	require.Len(t, fiaColl.Actions, 1)
	require.Equal(t, "guarantor_notice_required", fiaColl.Actions[0].Type)
}

func TestGuaranteeLifecycleEventHandler_SyncsRentalSummary(t *testing.T) {
	ren := &rental.Rental{ID: "r-1", TenantID: "t-1", ContractID: "c-1", DealID: "d-1"}
	repo := &stubRentalRepoForRouting{byContract: map[string]*rental.Rental{"c-1": ren}}
	handler := NewGuaranteeLifecycleEventHandler(repo)

	err := handler(context.Background(), contracts.GuaranteeUncoveredEvent{
		EventIDVal: "evt-u-1",
		Data: contracts.GuaranteeEventPayload{
			GuaranteeID: "g-1", TenantID: "t-1", ContractID: "c-1", DealID: "d-1",
			Type: "SEGURO_FIANCA", LegalCategory: "SEGURO_FIANCA", PayoutMode: "GUARANTEED_PAYOUT",
			ValidUntil: "2026-12-31",
		},
	})
	require.NoError(t, err)
	require.Len(t, repo.updated, 1)
	require.Equal(t, "GARANTIA_DESCOBERTA", ren.Guarantee.WorkflowStatus)
}

type staticPolicyReaderForFin struct {
	days int
}

func (s staticPolicyReaderForFin) GetGuaranteePolicy(_ context.Context, _ string) (clients.GuaranteePolicy, error) {
	return clients.GuaranteePolicy{SchemaVersion: 1, GuaranteedPayoutTriggerDays: s.days}, nil
}

type recordingFinBus struct {
	published []events.Event
}

func (b *recordingFinBus) Publish(_ context.Context, e events.Event) error {
	b.published = append(b.published, e)
	return nil
}
func (b *recordingFinBus) PublishReliable(ctx context.Context, e events.Event) error {
	return b.Publish(ctx, e)
}
func (b *recordingFinBus) Subscribe(string, events.EventHandler) error              { return nil }
func (b *recordingFinBus) SubscribeWithQueue(string, string, events.EventHandler) error { return nil }
func (b *recordingFinBus) Close() error                                             { return nil }

func TestDelinquencyService_OverduePayloadAndTenantTriggerDays(t *testing.T) {
	ctx := context.Background()
	renRepo := &stubRentalRepoForRouting{
		byContract: map[string]*rental.Rental{
			"c-guar": {
				ID: "r-1", TenantID: "t-1", ContractID: "c-guar",
				Guarantee: &rental.GuaranteeSummary{Type: "SEGURO_FIANCA", LegalCategory: "SEGURO_FIANCA", PayoutMode: "GUARANTEED_PAYOUT", ProviderCode: "porto"},
			},
			"c-fia": {
				ID: "r-2", TenantID: "t-1", ContractID: "c-fia",
				Guarantee: &rental.GuaranteeSummary{Type: "FIADOR", LegalCategory: "FIANCA", PayoutMode: "OWN_PORTFOLIO", GuarantorLeadID: "lead-fiador-1"},
			},
		},
	}
	bus := &recordingFinBus{}
	var triggered []string
	ds := NewDelinquencyService(nil, &stubCollRepoForRouting{}, bus, DefaultDelinquencyConfig()).
		WithRentalRepository(renRepo).
		WithGuaranteePolicyReader(staticPolicyReaderForFin{days: 7}).
		WithGuaranteeActivator(15, func(_ context.Context, _, collID string, gtype collection.GuaranteeType, prov string, _ float64, _, _ string) error {
			triggered = append(triggered, collID+":"+prov)
			return nil
		})

	ds.routeCollectionByGuarantee(ctx, &collection.Collection{
		ID: "col-7", TenantID: "t-1", ContractID: "c-guar", Status: collection.StatusActive, DaysOverdue: 7, TotalDebt: 2000,
	})
	require.Equal(t, []string{"col-7:porto"}, triggered)

	ch, err := charge.New("c-fia", "lead-tenant", "lead-owner", "prop-1", "t-1", charge.TypeRent, "Aluguel", "2026-12", 2500, time.Now().AddDate(0, 0, -5))
	require.NoError(t, err)
	ds.recordChargeOverdue(ctx, ch, true)
	require.Len(t, bus.published, 1)
	payload, ok := bus.published[0].Payload().(contracts.RentalChargeOverdueEventPayload)
	require.True(t, ok)
	require.Equal(t, "FIADOR", payload.GuaranteeType)
	require.Equal(t, "lead-fiador-1", payload.GuarantorLeadID)
}

func TestContractAmendedEventHandler_ReleasesGuarantorLeadID(t *testing.T) {
	ren := &rental.Rental{
		ID: "r-1", TenantID: "t-1", ContractID: "c-orig", DealID: "d-1",
		Guarantee: &rental.GuaranteeSummary{Type: "FIADOR", GuarantorLeadID: "lead-fiador-1"},
	}
	repo := &stubRentalRepoForRouting{byContract: map[string]*rental.Rental{"c-orig": ren}}
	handler := NewContractAmendedEventHandler(repo)

	err := handler(context.Background(), contracts.ContractAmendedEvent{
		Data: contracts.ContractAmendedEventPayload{
			TenantID: "t-1", OriginalContractID: "c-orig", NewContractID: "c-amend",
			DealID: "d-1", GuaranteeChanged: true, GuarantorReleased: true,
		},
	})
	require.NoError(t, err)
	require.Len(t, repo.updated, 1)
	require.Empty(t, ren.Guarantee.GuarantorLeadID)
}
