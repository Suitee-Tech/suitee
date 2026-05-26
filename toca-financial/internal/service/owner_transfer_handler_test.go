package service_test

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/service"
	"github.com/stretchr/testify/assert"
)

func newRentInput(_ *testing.T) service.ContractFinancialsInput {
	now := time.Now()
	return service.ContractFinancialsInput{
		Payload: &contracts.ContractSignedEventPayload{
			DealID:        "deal-rent-1",
			ContractID:    "cont-rent-1",
			TenantID:      "tenant-1",
			Value:         3000.0,
			CommissionPct: 10.0,
			Type:          "RENT",
			CustomerID:    "cust-1",
			OwnerID:       "owner-1",
			PropertyID:    "prop-1",
		},
		StartDate: now,
		EndDate:   now.AddDate(1, 0, 0),
	}
}

func newSaleInput(_ *testing.T) service.ContractFinancialsInput {
	now := time.Now()
	return service.ContractFinancialsInput{
		Payload: &contracts.ContractSignedEventPayload{
			DealID:        "deal-sale-1",
			ContractID:    "cont-sale-1",
			TenantID:      "tenant-1",
			Value:         2000.0,
			CommissionPct: 10.0,
			Type:          "SALE",
			CustomerID:    "cust-2",
			OwnerID:       "owner-2",
			PropertyID:    "prop-2",
		},
		StartDate: now,
		EndDate:   now.AddDate(1, 0, 0),
	}
}

func TestOwnerTransferHandler_CreatesTransferForRent(t *testing.T) {
	tRepo := &mockTransferRepo{}
	tService := service.NewTransferService(tRepo)

	h := service.NewOwnerTransferHandler(tService)
	err := h.Handle(context.Background(), newRentInput(t))

	assert.NoError(t, err)
	assert.NotNil(t, tRepo.created)
	assert.Equal(t, "cont-rent-1", tRepo.created.ContractID)
	assert.Equal(t, 3000.0, tRepo.created.GrossRent)
	assert.Equal(t, 10.0, tRepo.created.AdminFeePercent)
	assert.Equal(t, 300.0, tRepo.created.AdminFeeAmount)
	assert.Equal(t, 2700.0, tRepo.created.NetAmount)
}

func TestOwnerTransferHandler_CreatesTransferForSale(t *testing.T) {
	tRepo := &mockTransferRepo{}
	tService := service.NewTransferService(tRepo)

	h := service.NewOwnerTransferHandler(tService)
	err := h.Handle(context.Background(), newSaleInput(t))

	assert.NoError(t, err)
	assert.NotNil(t, tRepo.created)
	assert.Equal(t, "cont-sale-1", tRepo.created.ContractID)
	assert.Equal(t, 2000.0, tRepo.created.GrossRent)
}

func TestOwnerTransferHandler_FailsWhenServiceMissing(t *testing.T) {
	h := service.NewOwnerTransferHandler(nil)
	err := h.Handle(context.Background(), newSaleInput(t))
	assert.ErrorContains(t, err, "requires a TransferService")
}
