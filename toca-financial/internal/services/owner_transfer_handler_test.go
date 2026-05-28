package services_test

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/events/contracts"
	service "github.com/oginoino/toca/toca-financial/internal/services"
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

// FASE D — OwnerTransferHandler é no-op desde que o Transfer mensal
// passou a ser criado por charge paga via ChargeService.MarkPaid →
// TransferChargeHook.EnsureMonthlyForChargePaid (idempotente em
// (tenant, contract, reference_month)). Cobertura específica do hook
// vive em charge_service_test.go / transfer_service_test.go.

func TestOwnerTransferHandler_NoOpForRent(t *testing.T) {
	tRepo := &mockTransferRepo{}
	tService := service.NewTransferService(tRepo)

	h := service.NewOwnerTransferHandler(tService)
	err := h.Handle(context.Background(), newRentInput(t))

	assert.NoError(t, err)
	assert.Nil(t, tRepo.created, "Transfer NÃO deve mais ser criado no contract.signed; aguarda MarkPaid via TransferChargeHook")
}

func TestOwnerTransferHandler_NoOpForSale(t *testing.T) {
	tRepo := &mockTransferRepo{}
	tService := service.NewTransferService(tRepo)

	h := service.NewOwnerTransferHandler(tService)
	err := h.Handle(context.Background(), newSaleInput(t))

	assert.NoError(t, err)
	assert.Nil(t, tRepo.created, "Transfer NÃO deve mais ser criado no contract.signed; aguarda MarkPaid via TransferChargeHook")
}

func TestOwnerTransferHandler_NoOpWithoutService(t *testing.T) {
	h := service.NewOwnerTransferHandler(nil)
	err := h.Handle(context.Background(), newSaleInput(t))
	assert.NoError(t, err, "handler virou no-op; nil service não é mais erro")
}
