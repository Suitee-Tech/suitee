package services_test

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/partner_royalty"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

type fakeCrossRepo struct {
	ownerTenant    string
	ownerLookupErr error
	partnership    *repository.PartnershipFinancials
	partnershipErr error
}

func (f *fakeCrossRepo) PropertyOwnerTenant(_ context.Context, _ string) (string, error) {
	return f.ownerTenant, f.ownerLookupErr
}

func (f *fakeCrossRepo) ActivePartnershipBetween(_ context.Context, _, _ string) (*repository.PartnershipFinancials, error) {
	return f.partnership, f.partnershipErr
}

type mockPartnerRoyaltyRepo struct {
	created []*partner_royalty.PartnerRoyalty
}

func (m *mockPartnerRoyaltyRepo) Create(_ context.Context, pr *partner_royalty.PartnerRoyalty) error {
	m.created = append(m.created, pr)
	return nil
}
func (m *mockPartnerRoyaltyRepo) GetByID(_ context.Context, _, _ string) (*partner_royalty.PartnerRoyalty, error) {
	return nil, nil
}
func (m *mockPartnerRoyaltyRepo) GetBySourceEventID(_ context.Context, _, _ string) (*partner_royalty.PartnerRoyalty, error) {
	return nil, nil
}
func (m *mockPartnerRoyaltyRepo) List(_ context.Context, _ string, _, _ int64) ([]*partner_royalty.PartnerRoyalty, int64, error) {
	return nil, 0, nil
}

func newCrossCompanySaleInput() service.ContractFinancialsInput {
	return service.ContractFinancialsInput{
		Payload: &contracts.ContractSignedEventPayload{
			DealID:        "deal-cc",
			ContractID:    "cont-cc",
			TenantID:      "tenant-closer",
			PropertyID:    "prop-cc",
			Value:         2000.0,
			CommissionPct: 10.0, // commission amount = 200
			Type:          "SALE",
			CustomerID:    "cust-cc",
			OwnerID:       "owner-cc",
		},
	}
}

// Happy path: franchise partnership active, owner share + royalty land.
func TestCrossCompanyHandler_FranchiseSplitsAndRoyalty(t *testing.T) {
	txRepo := &mockTxRepo{}
	royaltyRepo := &mockPartnerRoyaltyRepo{}
	txService := service.NewTransactionService(txRepo)
	royaltyService := service.NewPartnerRoyaltyService(royaltyRepo)

	cross := &fakeCrossRepo{
		ownerTenant: "tenant-owner",
		partnership: &repository.PartnershipFinancials{
			ID:                "pf-1",
			Type:              "franchise",
			Status:            "active",
			RoyaltyPercentage: 10,
			RoyaltyBase:       "gross_commission",
			OwnerCompanyPct:   30,
			ClosingCompanyPct: 70,
			RequesterTenant:   "tenant-owner",
			TargetTenant:      "tenant-closer",
		},
	}

	h := service.NewCrossCompanyHandler(cross, txService, nil, royaltyService)
	err := h.Handle(context.Background(), newCrossCompanySaleInput())
	assert.NoError(t, err)

	assert.Len(t, txRepo.created, 1, "owner-company share row should be the only ledger write here")
	ownerTx := txRepo.created[0]
	assert.Equal(t, "tenant-owner", ownerTx.TenantID)
	assert.Equal(t, "Comissão Parceria", ownerTx.Category)
	assert.InDelta(t, 60.0, ownerTx.Value, 0.001) // 30% of 200

	assert.Len(t, royaltyRepo.created, 1)
	r := royaltyRepo.created[0]
	assert.Equal(t, "pf-1", r.PartnershipID)
	assert.Equal(t, "tenant-closer", r.PayerTenant)
	assert.Equal(t, "tenant-owner", r.PayeeTenant)
	assert.InDelta(t, 200.0, r.BaseAmount, 0.001)
	assert.InDelta(t, 10.0, r.Percentage, 0.001)
}

// Single-company deal: owner tenant equals deal tenant — no writes.
func TestCrossCompanyHandler_SingleCompanyIsNoOp(t *testing.T) {
	txRepo := &mockTxRepo{}
	txService := service.NewTransactionService(txRepo)

	cross := &fakeCrossRepo{ownerTenant: "tenant-closer"}
	h := service.NewCrossCompanyHandler(cross, txService, nil, nil)

	err := h.Handle(context.Background(), newCrossCompanySaleInput())
	assert.NoError(t, err)
	assert.Empty(t, txRepo.created)
}

// No partnership in place: cross-company deal, but the closing company
// keeps the full commission — no writes.
func TestCrossCompanyHandler_NoActivePartnership(t *testing.T) {
	txRepo := &mockTxRepo{}
	txService := service.NewTransactionService(txRepo)

	cross := &fakeCrossRepo{ownerTenant: "tenant-owner", partnership: nil}
	h := service.NewCrossCompanyHandler(cross, txService, nil, nil)

	err := h.Handle(context.Background(), newCrossCompanySaleInput())
	assert.NoError(t, err)
	assert.Empty(t, txRepo.created)
}

// Owner-tenant lookup error: typed BestEffortError for the chain to
// route into audit; nothing is written.
func TestCrossCompanyHandler_OwnerLookupError_ReturnsBestEffort(t *testing.T) {
	cross := &fakeCrossRepo{ownerLookupErr: errors.New("boom")}
	h := service.NewCrossCompanyHandler(cross, nil, nil, nil)

	err := h.Handle(context.Background(), newCrossCompanySaleInput())

	be, ok := service.AsBestEffort(err)
	assert.True(t, ok, "owner lookup failure must return BestEffortError")
	if ok {
		assert.Equal(t, "cross_company_owner_lookup", be.Phase)
	}
}

// Partnership lookup error: typed BestEffortError carrying the
// downstream phase tag.
func TestCrossCompanyHandler_PartnershipLookupError_ReturnsBestEffort(t *testing.T) {
	cross := &fakeCrossRepo{ownerTenant: "tenant-owner", partnershipErr: errors.New("partnership down")}
	h := service.NewCrossCompanyHandler(cross, nil, nil, nil)

	err := h.Handle(context.Background(), newCrossCompanySaleInput())

	be, ok := service.AsBestEffort(err)
	assert.True(t, ok)
	if ok {
		assert.Equal(t, "cross_company_partnership_lookup", be.Phase)
	}
}

// Nil cross-repo is a hard no-op (matches the legacy "hooks not wired"
// behaviour).
func TestCrossCompanyHandler_NilCrossRepo_IsNoOp(t *testing.T) {
	h := service.NewCrossCompanyHandler(nil, nil, nil, nil)
	err := h.Handle(context.Background(), newCrossCompanySaleInput())
	assert.NoError(t, err)
}
