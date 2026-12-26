package services_test

import (
	"context"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	pkgevents "github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
	"github.com/oginoino/toca/toca-ops/internal/models/key"
	"github.com/oginoino/toca/toca-ops/internal/services"
	"github.com/stretchr/testify/assert"
)

func TestContractSignedInspectionHandler_CreatesEntryInspection(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := services.NewInspectionService(repo, bus)
	handler := services.NewContractSignedInspectionHandler(svc)

	evt := contracts.ContractSignedEvent{
		EventIDVal: "evt-1",
		Data: contracts.ContractSignedEventPayload{
			DealID:     "deal-1",
			ContractID: "contract-1",
			TenantID:   "tenant-1",
			SignedAt:   "2026-06-01T10:00:00Z",
			StartDate:  "2026-06-15T00:00:00Z",
			Type:       "locacao",
			CustomerID: "cust-1",
			OwnerID:    "owner-1",
			PropertyID: "prop-1",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))

	derivedID := pkgevents.DeriveNotificationID("contract-1", "inspection.entry")
	stored, err := repo.GetByID(context.Background(), "tenant-1", derivedID)
	assert.NoError(t, err)
	if assert.NotNil(t, stored) {
		assert.Equal(t, inspection.TypeEntry, stored.Type)
		assert.Equal(t, inspection.StatusAgendada, stored.Status)
		assert.Equal(t, "contract-1", stored.ContractID)
		assert.Equal(t, "prop-1", stored.PropertyID)
	}
	assert.Len(t, bus.byName("inspection.scheduled"), 1)
}

func TestContractSignedInspectionHandler_Idempotent(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := services.NewInspectionService(repo, bus)
	handler := services.NewContractSignedInspectionHandler(svc)

	evt := contracts.ContractSignedEvent{
		EventIDVal: "evt-1",
		Data: contracts.ContractSignedEventPayload{
			ContractID: "contract-9",
			TenantID:   "tenant-1",
			PropertyID: "prop-1",
			Type:       "locacao",
			StartDate:  "2026-06-15T00:00:00Z",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	assert.NoError(t, handler(context.Background(), evt))
	assert.Len(t, bus.byName("inspection.scheduled"), 1, "second delivery must no-op")
}

func TestContractSignedInspectionHandler_SkipsSaleContracts(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := services.NewInspectionService(repo, bus)
	handler := services.NewContractSignedInspectionHandler(svc)

	evt := contracts.ContractSignedEvent{
		Data: contracts.ContractSignedEventPayload{
			ContractID: "contract-sale-1",
			TenantID:   "tenant-1",
			PropertyID: "prop-1",
			Type:       "venda",
			StartDate:  "2026-06-15T00:00:00Z",
		},
	}
	assert.NoError(t, handler(context.Background(), evt))
	assert.Empty(t, bus.byName("inspection.scheduled"))
}

func TestGuaranteeGate_BlocksKeysUntilActivatedOrOverridden(t *testing.T) {
	ctx := context.Background()
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := services.NewInspectionService(repo, bus)
	signedHandler := services.NewContractSignedInspectionHandler(svc)
	guaranteeHandler := services.NewGuaranteeLifecycleHandler(svc)

	assert.NoError(t, signedHandler(ctx, contracts.ContractSignedEvent{
		EventIDVal: "evt-signed-g1",
		Data: contracts.ContractSignedEventPayload{
			ContractID: "contract-g1",
			TenantID:   "tenant-1",
			PropertyID: "prop-1",
			Type:       "locacao",
			StartDate:  "2026-07-01T00:00:00Z",
			Guarantee: &contracts.ContractGuaranteePayload{
				Type:           "SEGURO_FIANCA",
				WorkflowStatus: "PENDING_POST_SIGN",
			},
		},
	}))

	id := pkgevents.DeriveNotificationID("contract-g1", "inspection.entry")
	insp, err := repo.GetByID(ctx, "tenant-1", id)
	assert.NoError(t, err)
	assert.Equal(t, "PENDING_PAYMENT", insp.GuaranteeStatus)

	// Releasing keys without guarantee active or override fails.
	attempt := *insp
	attempt.KeysReleased = true
	assert.ErrorIs(t, svc.Update(ctx, &attempt), services.ErrGuaranteeRequiredForKeys)

	// Override with explicit reason succeeds.
	attemptOverride := *insp
	attemptOverride.KeysReleased = true
	attemptOverride.OverrideGuaranteeGate = true
	attemptOverride.KeysOverrideReason = "Autorizado pela diretoria"
	assert.NoError(t, svc.Update(ctx, &attemptOverride))

	// Activating guarantee unlocks future inspections.
	assert.NoError(t, guaranteeHandler(ctx, contracts.GuaranteeActivatedEvent{
		EventIDVal: "evt-act-g1",
		Data: contracts.GuaranteeEventPayload{
			ContractID: "contract-g1",
			TenantID:   "tenant-1",
			Type:       "SEGURO_FIANCA",
			Status:     "GARANTIA_ATIVA",
		},
	}))
	afterAct, err := repo.GetByID(ctx, "tenant-1", id)
	assert.NoError(t, err)
	assert.Equal(t, "GARANTIA_ATIVA", afterAct.GuaranteeStatus)
}

func TestContractSignedInspectionHandler_AcceptsMapPayload(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := services.NewInspectionService(repo, bus)
	handler := services.NewContractSignedInspectionHandler(svc)

	rawPayload := map[string]interface{}{
		"contract_id": "contract-raw",
		"tenant_id":   "tenant-1",
		"property_id": "prop-1",
		"type":        "locacao",
		"start_date":  "2026-07-01",
	}
	evt := mockEvent{name: "deal.contract.signed", payload: rawPayload}
	assert.NoError(t, handler(context.Background(), evt))

	derivedID := pkgevents.DeriveNotificationID("contract-raw", "inspection.entry")
	stored, _ := repo.GetByID(context.Background(), "tenant-1", derivedID)
	assert.NotNil(t, stored)
}

func TestContractSignedInspectionHandler_SkipsAmendment(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := services.NewInspectionService(repo, bus)
	handler := services.NewContractSignedInspectionHandler(svc)

	structEvt := contracts.ContractSignedEvent{
		EventIDVal: "evt-amend-1",
		Data: contracts.ContractSignedEventPayload{
			DealID:           "deal-1",
			ContractID:       "amend-1",
			AmendsContractID: "orig-1",
			TenantID:         "tenant-1",
			PropertyID:       "prop-1",
			Type:             "locacao",
			StartDate:        "2026-06-15T00:00:00Z",
		},
	}
	assert.NoError(t, handler(context.Background(), structEvt))

	mapEvt := mockEvent{
		name: "deal.contract.signed",
		payload: map[string]interface{}{
			"deal_id":            "deal-1",
			"contract_id":        "amend-2",
			"amends_contract_id": "amend-1",
			"tenant_id":          "tenant-1",
			"property_id":        "prop-1",
			"type":               "locacao",
			"start_date":         "2026-06-15T00:00:00Z",
		},
	}
	assert.NoError(t, handler(context.Background(), mapEvt))
	assert.Empty(t, bus.byName("inspection.scheduled"))
}

type mockEvent struct {
	name    string
	payload interface{}
}

func (m mockEvent) EventID() string      { return "" }
func (m mockEvent) Name() string         { return m.name }
func (m mockEvent) Payload() interface{} { return m.payload }

var _ pkgevents.Event = mockEvent{}

type staticGuaranteePolicyReader struct {
	policy clients.GuaranteePolicy
	err    error
}

func (s staticGuaranteePolicyReader) GetGuaranteePolicy(_ context.Context, _ string) (clients.GuaranteePolicy, error) {
	return s.policy, s.err
}

func TestGuaranteeKeySyncAndMonotonicityAndPolicy(t *testing.T) {
	ctx := context.Background()
	inspRepo := newInMemoryInspectionRepo()
	keyRepo := newInMemoryKeyRepo()
	bus := &captureEventBus{}
	policy := staticGuaranteePolicyReader{policy: clients.GuaranteePolicy{SchemaVersion: 1, RequireActiveForKeys: true}}

	inspSvc := services.NewInspectionService(inspRepo, bus).WithGuaranteePolicy(policy)
	keySvc := services.NewKeyService(keyRepo).WithGuaranteePolicy(policy)
	k := key.New("prop-k1", "CH-1", "Portaria", "", "tenant-1")
	assert.NoError(t, keyRepo.Create(ctx, k))

	signedHandler := services.NewContractSignedInspectionHandler(inspSvc, keySvc)
	guaranteeHandler := services.NewGuaranteeLifecycleHandler(inspSvc, keySvc)

	assert.NoError(t, signedHandler(ctx, contracts.ContractSignedEvent{
		EventIDVal: "evt-signed-k1",
		Data: contracts.ContractSignedEventPayload{
			ContractID: "contract-k1",
			TenantID:   "tenant-1",
			PropertyID: "prop-k1",
			Type:       "locacao",
			SignedAt:   "2026-07-01T10:00:00Z",
			StartDate:  "2026-07-02T00:00:00Z",
			Guarantee: &contracts.ContractGuaranteePayload{
				Type:           "SEGURO_FIANCA",
				WorkflowStatus: "PENDING_POST_SIGN",
			},
		},
	}))

	gotKey, err := keyRepo.GetByID(ctx, "tenant-1", k.ID)
	assert.NoError(t, err)
	assert.Equal(t, "contract-k1", gotKey.ContractID)
	assert.Equal(t, "PENDING_PAYMENT", gotKey.GuaranteeStatus)

	// Checkout blocked while pending and policy RequireActiveForKeys=true.
	_, err = keySvc.CheckOut(ctx, "tenant-1", k.ID, "corretor-1")
	assert.ErrorIs(t, err, services.ErrGuaranteeRequiredForKeys)

	// Activate at T+2h, then deliver stale PENDING event at T+1h -> must ignore stale event!
	assert.NoError(t, guaranteeHandler(ctx, contracts.GuaranteeActivatedEvent{
		EventIDVal: "evt-act-k1",
		Data: contracts.GuaranteeEventPayload{
			ContractID: "contract-k1",
			TenantID:   "tenant-1",
			Type:       "SEGURO_FIANCA",
			Status:     "GARANTIA_ATIVA",
			OccurredAt: "2026-07-01T12:00:00Z",
		},
	}))
	assert.NoError(t, guaranteeHandler(ctx, contracts.GuaranteeUpdatedEvent{
		EventIDVal: "evt-stale-k1",
		Data: contracts.GuaranteeEventPayload{
			ContractID: "contract-k1",
			TenantID:   "tenant-1",
			Type:       "SEGURO_FIANCA",
			Status:     "PENDING_PAYMENT",
			OccurredAt: "2026-07-01T11:00:00Z",
		},
	}))

	gotKey, err = keyRepo.GetByID(ctx, "tenant-1", k.ID)
	assert.NoError(t, err)
	assert.Equal(t, "GARANTIA_ATIVA", gotKey.GuaranteeStatus)

	id := pkgevents.DeriveNotificationID("contract-k1", "inspection.entry")
	gotInsp, err := inspRepo.GetByID(ctx, "tenant-1", id)
	assert.NoError(t, err)
	assert.Equal(t, "GARANTIA_ATIVA", gotInsp.GuaranteeStatus)

	// Policy RequireActiveForKeys=false lets an uncovered key check out without override.
	assert.NoError(t, guaranteeHandler(ctx, contracts.GuaranteeUncoveredEvent{
		EventIDVal: "evt-unc-k1",
		Data: contracts.GuaranteeEventPayload{
			ContractID: "contract-k1",
			TenantID:   "tenant-1",
			Type:       "SEGURO_FIANCA",
			Status:     "GARANTIA_DESCOBERTA",
			OccurredAt: "2026-07-02T12:00:00Z",
		},
	}))
	keySvcRelaxed := services.NewKeyService(keyRepo).WithGuaranteePolicy(staticGuaranteePolicyReader{
		policy: clients.GuaranteePolicy{SchemaVersion: 1, RequireActiveForKeys: false},
	})
	checkedOut, err := keySvcRelaxed.CheckOut(ctx, "tenant-1", k.ID, "corretor-1")
	assert.NoError(t, err)
	assert.Equal(t, key.StatusCheckedOut, checkedOut.Status)
}
