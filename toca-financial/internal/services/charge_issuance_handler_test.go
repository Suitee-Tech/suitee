package services_test

import (
	"context"
	"testing"

	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

func TestChargeIssuanceHandler_SALE_noChargesIssued(t *testing.T) {
	cRepo := &mockChargeRepo{}
	cService := service.NewChargeService(cRepo, nil)

	// Modelo manual: sem SaleBillingPlanService e sem gateway, nenhuma
	// cobrança é emitida na assinatura. O provisionamento de comissão /
	// payout acontece nos passos seguintes da chain.
	h := service.NewChargeIssuanceHandler(cService, nil, nil, nil)
	err := h.Handle(context.Background(), newSaleInput(t))

	assert.NoError(t, err)
	assert.Nil(t, cRepo.created, "nenhuma cobrança deve ser emitida no modelo manual")
}

func TestChargeIssuanceHandler_RENT_noChargesIssued(t *testing.T) {
	cRepo := &mockChargeRepo{}
	cService := service.NewChargeService(cRepo, nil)

	// RENT com rentalConfigService nil → provisionRentalConfig é no-op e
	// nenhuma cobrança é criada.
	h := service.NewChargeIssuanceHandler(cService, nil, nil, nil)
	err := h.Handle(context.Background(), newRentInput(t))

	assert.NoError(t, err)
	assert.Nil(t, cRepo.created, "RENT não emite cobrança na assinatura")
}

func TestChargeIssuanceHandler_NilRentalServiceSkipsAggregate(t *testing.T) {
	cRepo := &mockChargeRepo{}
	cService := service.NewChargeService(cRepo, nil)

	// rentalService nil — aggregate creation is skipped without error.
	h := service.NewChargeIssuanceHandler(cService, nil, nil, nil)
	in := newRentInput(t)
	err := h.Handle(context.Background(), in)
	assert.NoError(t, err)
}
