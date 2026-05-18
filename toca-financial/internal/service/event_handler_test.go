package service_test

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"github.com/oginoino/toca/toca-financial/internal/service"
	"github.com/stretchr/testify/assert"
)

// Mock Repositories

type mockChargeRepo struct {
	created *charge.Charge
}

func (m *mockChargeRepo) Create(ctx context.Context, c *charge.Charge) error {
	m.created = c
	return nil
}
func (m *mockChargeRepo) GetByID(ctx context.Context, tenantID, id string) (*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*charge.Charge, error) {
	if m.created != nil && m.created.SourceEventID == sourceEventID {
		return m.created, nil
	}
	return nil, nil
}
func (m *mockChargeRepo) Update(ctx context.Context, c *charge.Charge) error { return nil }
func (m *mockChargeRepo) Delete(ctx context.Context, id string) error        { return nil }
func (m *mockChargeRepo) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) ListByLeadIDs(ctx context.Context, tenantID string, leadIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) Search(ctx context.Context, tenantID string, filter charge.SearchFilter) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) AgingReport(ctx context.Context, tenantID string) ([]charge.AgingBucket, error) {
	return nil, nil
}
func (m *mockChargeRepo) GetDelinquencyStats(ctx context.Context, tenantID string) (*charge.DelinquencyStats, error) {
	return nil, nil
}
func (m *mockChargeRepo) BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status charge.Status) error {
	return nil
}
func (m *mockChargeRepo) ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListPendingPastDue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListDistinctTenantIDs(ctx context.Context) ([]string, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) UpdateStatus(ctx context.Context, id string, status charge.Status, paidAt *time.Time, paidAmount *float64, paymentMethod string) error {
	return nil
}

type mockTransferRepo struct {
	created *transfer.OwnerTransfer
}

func (m *mockTransferRepo) Create(ctx context.Context, t *transfer.OwnerTransfer) error {
	m.created = t
	return nil
}
func (m *mockTransferRepo) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	return nil, nil
}
func (m *mockTransferRepo) Update(ctx context.Context, t *transfer.OwnerTransfer) error { return nil }
func (m *mockTransferRepo) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (m *mockTransferRepo) UpdateStatus(ctx context.Context, tenantID, id string, status transfer.Status) error {
	return nil
}
func (m *mockTransferRepo) Search(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (m *mockTransferRepo) ListByOwnerLeadIDs(ctx context.Context, tenantID string, ownerLeadIDs []string, filter transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

type mockTxRepo struct {
	created []*transaction.Transaction
}

func (m *mockTxRepo) Create(ctx context.Context, t *transaction.Transaction) error {
	m.created = append(m.created, t)
	return nil
}
func (m *mockTxRepo) GetByID(ctx context.Context, id string) (*transaction.Transaction, error) {
	return nil, nil
}
func (m *mockTxRepo) Update(ctx context.Context, t *transaction.Transaction) error { return nil }
func (m *mockTxRepo) Delete(ctx context.Context, id string, tenantID string) error { return nil }
func (m *mockTxRepo) List(ctx context.Context, tenantID string, contractID string, limit, offset int64) ([]*transaction.Transaction, int64, error) {
	return nil, 0, nil
}
func (m *mockTxRepo) Search(ctx context.Context, tenantID string, filter transaction.SearchFilter) ([]*transaction.Transaction, int64, error) {
	return nil, 0, nil
}
func (m *mockTxRepo) GetStats(ctx context.Context, tenantID string) (map[string]interface{}, error) {
	return nil, nil
}

type mockEvent struct {
	name    string
	payload interface{}
}

func (m mockEvent) Name() string         { return m.name }
func (m mockEvent) Payload() interface{} { return m.payload }

func TestContractSignedEventHandler(t *testing.T) {
	cRepo := &mockChargeRepo{}
	tRepo := &mockTransferRepo{}
	txRepo := &mockTxRepo{}

	cService := service.NewChargeService(cRepo, nil, nil)
	tService := service.NewTransferService(tRepo)
	txService := service.NewTransactionService(txRepo)

	handler := service.NewContractSignedEventHandler(nil, cService, tService, txService, nil, nil)

	payload := map[string]interface{}{
		"contract_id":    "cont-1",
		"deal_id":        "deal-1",
		"tenant_id":      "tenant-1",
		"type":           "SALE",
		"value":          2000.0,
		"commission_pct": 10.0,
		"customer_id":    "cust-1",
		"owner_id":       "owner-1",
		"property_id":    "prop-1",
		"broker_participations": []interface{}{
			map[string]interface{}{
				"broker_id":  "broker-1",
				"role":       "captador",
				"percentage": 50.0,
			},
			map[string]interface{}{
				"broker_id":  "broker-2",
				"role":       "fechamento",
				"percentage": 50.0,
			},
		},
	}

	event := mockEvent{
		name:    "contract.signed",
		payload: payload,
	}

	err := handler(context.Background(), event)
	assert.NoError(t, err)

	// Verify Charge
	assert.NotNil(t, cRepo.created)
	assert.Equal(t, "cont-1", cRepo.created.ContractID)
	assert.Equal(t, 2000.0, cRepo.created.Amount.Float())
	assert.Equal(t, charge.TypeSale, cRepo.created.Type)

	// Verify Transfer
	assert.NotNil(t, tRepo.created)
	assert.Equal(t, "cont-1", tRepo.created.ContractID)
	assert.Equal(t, 2000.0, tRepo.created.GrossRent)
	assert.Equal(t, 10.0, tRepo.created.AdminFeePercent)
	assert.Equal(t, 200.0, tRepo.created.AdminFeeAmount)
	assert.Equal(t, 1800.0, tRepo.created.NetAmount)

	// Verify Commission TXs
	assert.Len(t, txRepo.created, 2)
	assert.Equal(t, 100.0, txRepo.created[0].Value) // 50% of 200 (commission amount)
	assert.Equal(t, "Comissão - captador (50.0%)", txRepo.created[0].Description)
}

func TestContractSignedEventHandler_Validation(t *testing.T) {
	cService := service.NewChargeService(&mockChargeRepo{}, nil, nil)
	tService := service.NewTransferService(&mockTransferRepo{})
	txService := service.NewTransactionService(&mockTxRepo{})

	handler := service.NewContractSignedEventHandler(nil, cService, tService, txService, nil, nil)

	t.Run("Zero Value", func(t *testing.T) {
		event := mockEvent{
			name: "contract.signed",
			payload: map[string]interface{}{
				"contract_id": "cont-1",
				"deal_id":     "deal-1",
				"value":       0.0,
			},
		}
		err := handler(context.Background(), event)
		assert.ErrorContains(t, err, "invalid contract value")
	})

	t.Run("Missing Parties", func(t *testing.T) {
		event := mockEvent{
			name: "contract.signed",
			payload: map[string]interface{}{
				"contract_id": "cont-1",
				"deal_id":     "deal-1",
				"value":       1000.0,
			},
		}
		err := handler(context.Background(), event)
		assert.ErrorContains(t, err, "invalid contract parties")
	})
}
func (m mockEvent) EventID() string {
	return ""
}
