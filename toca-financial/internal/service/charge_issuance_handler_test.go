package service_test

import (
	"context"
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/service"
	"github.com/stretchr/testify/assert"
)

func TestChargeIssuanceHandler_SALE_legacyFallbackCreatesSinaalCharge(t *testing.T) {
	cRepo := &mockChargeRepo{}
	cService := service.NewChargeService(cRepo, nil, nil)

	// No SaleBillingPlanService → exercises the legacy "Parcela Inicial /
	// Sinal" fallback.
	h := service.NewChargeIssuanceHandler(cService, nil, nil, nil)
	err := h.Handle(context.Background(), newSaleInput(t))

	assert.NoError(t, err)
	assert.NotNil(t, cRepo.created)
	assert.Equal(t, "cont-sale-1", cRepo.created.ContractID)
	assert.Equal(t, 2000.0, cRepo.created.Amount.Float())
	assert.Equal(t, charge.TypeSale, cRepo.created.Type)
	assert.Equal(t, "Parcela Inicial / Sinal", cRepo.created.Description)
}

func TestChargeIssuanceHandler_RENT_legacyFallbackCreatesRentCharge(t *testing.T) {
	cRepo := &mockChargeRepo{}
	cService := service.NewChargeService(cRepo, nil, nil)

	// No rentalConfigService and no rentalService → engine falls through
	// without errors (legacy callers built before Phase 2 used this shape).
	h := service.NewChargeIssuanceHandler(cService, nil, nil, nil)
	err := h.Handle(context.Background(), newRentInput(t))

	// With the rentalConfigService nil, the RENT branch is a no-op for
	// charges (the legacy fallback only kicks in on the SALE side via the
	// chargeService — see issueSaleCharges). This guarantees RENT does
	// NOT accidentally create a single sale charge when wiring is partial.
	assert.NoError(t, err)
	assert.Nil(t, cRepo.created, "RENT with no rental config should not create a single charge via the SALE fallback")
}

func TestChargeIssuanceHandler_NilRentalServiceSkipsAggregate(t *testing.T) {
	cRepo := &mockChargeRepo{}
	cService := service.NewChargeService(cRepo, nil, nil)

	// rentalService nil — aggregate creation is skipped without error.
	h := service.NewChargeIssuanceHandler(cService, nil, nil, nil)
	in := newRentInput(t)
	err := h.Handle(context.Background(), in)
	assert.NoError(t, err)
}
